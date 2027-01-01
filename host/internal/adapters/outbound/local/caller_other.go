// Stands for the check of a connection's other end on systems where Voss has none.

//go:build !linux

package local

import "net"

const knowsCaller = false

func heldBy(net.Conn, uint32) bool { return false }
