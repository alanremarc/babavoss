// Asks Linux which account holds the other end of a loopback connection.
package local

import (
	"bytes"
	"encoding/binary"
	"net"
	"syscall"
)

const knowsCaller = true

const (
	sockDiagByFamily = 20
	tcpEstablished   = 1
)

// A connection as sock_diag names it, seen from the end that is asked about.
type socketID struct {
	FromPort, ToPort [2]byte
	From, To         [16]byte
	Interface        uint32
	Cookie           [2]uint32
}

type socketQuestion struct {
	Header                          syscall.NlMsghdr
	Family, Protocol, Extensions, _ uint8
	States                          uint32
	ID                              socketID
}

type socketAnswer struct {
	Header                        syscall.NlMsghdr
	Family, State, Timer, Retries uint8
	ID                            socketID
	Expires, Unread, Unsent       uint32
	User, Inode                   uint32
}

// heldBy says whether an open socket of an account is at the other end.
func heldBy(c net.Conn, user uint32) bool {
	tcp, ok := c.(*net.TCPConn)
	if !ok {
		return false
	}
	// A program that closed its end leaves a socket without an owner, which older kernels report as one of root.
	// Such a socket has no inode and is no longer established. It can be let go in the middle of one answer, but
	// not before two. While this end stays established, both answers are about the same connection.
	for range 2 {
		peer, err := otherEnd(tcp)
		if err != nil || peer.State != tcpEstablished || peer.Inode == 0 || peer.User != user || !established(tcp) {
			return false
		}
	}
	return true
}

func otherEnd(c *net.TCPConn) (answer socketAnswer, err error) {
	from, to := c.RemoteAddr().(*net.TCPAddr), c.LocalAddr().(*net.TCPAddr)
	question := socketQuestion{Family: syscall.AF_INET, Protocol: syscall.IPPROTO_TCP, States: 1 << tcpEstablished}
	question.Header = syscall.NlMsghdr{Len: uint32(binary.Size(question)), Type: sockDiagByFamily, Flags: syscall.NLM_F_REQUEST}
	binary.BigEndian.PutUint16(question.ID.FromPort[:], uint16(from.Port))
	binary.BigEndian.PutUint16(question.ID.ToPort[:], uint16(to.Port))
	copy(question.ID.From[:], from.IP.To4())
	copy(question.ID.To[:], to.IP.To4())
	question.ID.Cookie = [2]uint32{^uint32(0), ^uint32(0)}
	asked, err := binary.Append(nil, binary.NativeEndian, question)
	if err != nil {
		return answer, err
	}
	fd, err := syscall.Socket(syscall.AF_NETLINK, syscall.SOCK_DGRAM|syscall.SOCK_CLOEXEC, syscall.NETLINK_INET_DIAG)
	if err != nil {
		return answer, err
	}
	defer syscall.Close(fd)
	if err := syscall.Sendto(fd, asked, 0, &syscall.SockaddrNetlink{Family: syscall.AF_NETLINK}); err != nil {
		return answer, err
	}
	// The kernel has answered by the time the question is sent.
	said := make([]byte, 4096)
	n, sender, err := syscall.Recvfrom(fd, said, syscall.MSG_DONTWAIT)
	if err != nil {
		return answer, err
	}
	if kernel, ok := sender.(*syscall.SockaddrNetlink); !ok || kernel.Pid != 0 {
		return answer, syscall.EPERM
	}
	if err := binary.Read(bytes.NewReader(said[:n]), binary.NativeEndian, &answer); err != nil {
		return answer, err
	}
	about := answer.ID
	about.Interface, about.Cookie = question.ID.Interface, question.ID.Cookie
	if answer.Header.Type != sockDiagByFamily || answer.Family != syscall.AF_INET || about != question.ID {
		return answer, syscall.ENOENT
	}
	return answer, nil
}

// established says whether this end is open and has not heard the other one close.
func established(c *net.TCPConn) bool {
	raw, err := c.SyscallConn()
	if err != nil {
		return false
	}
	state := [4]byte{}
	err = raw.Control(func(fd uintptr) {
		// The state is the first byte of what TCP_INFO tells.
		if info, err := syscall.GetsockoptInt(int(fd), syscall.IPPROTO_TCP, syscall.TCP_INFO); err == nil {
			binary.NativeEndian.PutUint32(state[:], uint32(info))
		}
	})
	return err == nil && state[0] == tcpEstablished
}
