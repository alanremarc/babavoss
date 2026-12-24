// The most that one host call may bring into memory, and how reading stops there.
package hostio

import (
	"bytes"
	"io"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

// maxPayloadBytes bounds a file that is read, each output of a command, and the body of an HTTP answer.
const maxPayloadBytes = 16 << 20

func tooLarge(what string, limit int64) error {
	return domain.NewError(domain.E_INVALID, "%s is larger than the %d bytes a host call may give back", what, limit)
}

// readUpTo reads to the end, and fails when there is more than limit. what names the source for the error.
func readUpTo(source io.Reader, limit int64, what string) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(source, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > limit {
		return nil, tooLarge(what, limit)
	}
	return data, nil
}

// cappedBuffer keeps what is written up to limit. The first write past it fails, and calls onFull.
type cappedBuffer struct {
	kept   bytes.Buffer // not embedded: its ReadFrom would go around the limit
	limit  int64
	full   bool
	onFull func()
}

func (b *cappedBuffer) Write(data []byte) (int, error) {
	if int64(b.kept.Len()+len(data)) > b.limit {
		b.full = true
		b.onFull()
		return 0, io.ErrShortWrite
	}
	return b.kept.Write(data)
}
