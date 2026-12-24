// Text and arguments between Go and QuickJS, without the leaks of the binding.
package quickjs

import (
	"encoding/binary"

	"github.com/fastschema/qjs"
)

// setHostFunc registers a native function that returns undefined. The binding hands it clones of the arguments and
// never frees them, so they are freed here once fn returns; fn must not keep them.
func setHostFunc(qctx *qjs.Context, name string, fn func(args []*qjs.Value)) {
	qctx.SetFunc(name, func(this *qjs.This) (*qjs.Value, error) {
		args := this.Args()
		defer func() {
			for _, arg := range args {
				arg.Free()
			}
		}()
		fn(args)
		return this.Context().NewUndefined(), nil
	})
}

// newString is Context.NewString without its leak: that one never frees the buffer it copies the text through.
func newString(qctx *qjs.Context, text string) *qjs.Value {
	buf := qctx.NewStringHandle(text)
	defer qctx.FreeHandle(buf.Raw())
	return qctx.Call("QJS_NewString", qctx.Raw(), buf.Raw())
}

// readString is Value.String without its leak: that one never releases the C string QuickJS made for it.
func readString(v *qjs.Value) string {
	qctx := v.Context()
	ref := qctx.Call("QJS_ToCString", qctx.Raw(), v.Raw()).Raw()
	if ref == 0 {
		return ""
	}
	defer qctx.FreeHandle(ref)
	// QJS_ToCString returns a pointer to one word: the address in the high half, the length in the low half.
	packed := binary.LittleEndian.Uint64(qctx.MemRead(uint32(ref), 8))
	addr, size := packed>>32, packed&0xffffffff
	defer qctx.Call("JS_FreeCString", qctx.Raw(), addr)
	if size == 0 {
		return ""
	}
	return string(qctx.MemRead(uint32(addr), size))
}
