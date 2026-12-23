// The native functions by which the bootstrap of a VM reaches the voss.
package vm

import (
	"crypto/rand"
	"encoding/json"
	"fmt"

	"github.com/fastschema/qjs"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// registerBridge gives the bootstrap its native functions. It keeps them to itself and deletes them from globalThis.
func (inst *qjsInstance) registerBridge(qctx *qjs.Context) {
	qctx.SetFunc("__qjsRandomUUID", func(this *qjs.This) (*qjs.Value, error) {
		return newString(this.Context(), randomUUIDv4()), nil
	})
	setHostFunc(qctx, "__qjsNotifyReady", func(args []*qjs.Value) {
		close(inst.ready) // the bootstrap says it once
	})
	setHostFunc(qctx, "__qjsEmitCall", func(args []*qjs.Value) {
		if len(args) < 4 {
			return
		}
		id := readString(args[0])
		name := contracts.HostCallName(readString(args[1]))
		var params json.RawMessage
		if text := readString(args[2]); text != "" && text != "undefined" && text != "null" {
			params = json.RawMessage(text)
		}
		var cause *contracts.CallCause
		if text := readString(args[3]); text != "" {
			_ = json.Unmarshal([]byte(text), &cause)
		}
		go inst.runCall(id, name, params, cause)
	})
	setHostFunc(qctx, "__qjsSendReply", func(args []*qjs.Value) {
		if len(args) < 3 {
			return
		}
		id, ok, payload := readString(args[0]), args[1].Bool(), readString(args[2])
		if ok {
			if payload == "undefined" { // a value that JSON has no form for, such as a function
				payload = ""
			}
			inst.takeReply(id, programReply{result: json.RawMessage(payload)})
			return
		}
		shape := contracts.HostErrorShape{Message: "the program failed"}
		_ = json.Unmarshal([]byte(payload), &shape)
		if shape.Code == "" {
			shape.Code = contracts.E_PROGRAM_FAILED
		}
		inst.takeReply(id, programReply{err: contracts.ProgramError{Shape: shape}})
	})
	setHostFunc(qctx, "__qjsSetTimer", func(args []*qjs.Value) {
		if len(args) < 3 {
			return
		}
		inst.scheduleTimer(args[0].Int64(), args[1].Int64(), args[2].Bool())
	})
	setHostFunc(qctx, "__qjsClearTimer", func(args []*qjs.Value) {
		if len(args) < 1 {
			return
		}
		inst.clearTimer(args[0].Int64())
	})
}

func randomUUIDv4() string {
	var b [16]byte
	_, _ = rand.Read(b[:]) // never fails
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%08x-%04x-%04x-%04x-%012x",
		b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}
