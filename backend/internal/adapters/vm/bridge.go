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
		inst.enqueueWrite(contracts.VMToVoss{Type: "ready"})
	})
	setHostFunc(qctx, "__qjsEmitCall", func(args []*qjs.Value) {
		if len(args) < 3 {
			return
		}
		id := readString(args[0])
		method := contracts.HostCallName(readString(args[1]))
		paramsStr := readString(args[2])

		var params any
		if paramsStr != "" && paramsStr != "undefined" && paramsStr != "null" {
			params = json.RawMessage(paramsStr)
		}
		var cause *contracts.CallCause
		if len(args) > 3 {
			if causeStr := readString(args[3]); causeStr != "" {
				_ = json.Unmarshal([]byte(causeStr), &cause)
			}
		}
		inst.enqueueWrite(contracts.VMToVoss{
			Type:   "call",
			ID:     id,
			Method: method,
			Params: params,
			Cause:  cause,
		})
	})
	setHostFunc(qctx, "__qjsSendReply", func(args []*qjs.Value) {
		if len(args) < 3 {
			return
		}
		id := readString(args[0])
		ok := args[1].Bool()
		payloadStr := readString(args[2])

		if ok {
			var res any
			if payloadStr != "" && payloadStr != "undefined" {
				res = json.RawMessage(payloadStr)
			}
			inst.enqueueWrite(contracts.VMToVoss{
				Type:   "reply",
				ID:     id,
				OK:     true,
				Result: res,
			})
			return
		}

		shape := contracts.HostErrorShape{
			Code:    contracts.E_PROGRAM_FAILED,
			Message: "the program failed",
		}
		if payloadStr != "" {
			_ = json.Unmarshal([]byte(payloadStr), &shape)
			if shape.Code == "" {
				shape.Code = contracts.E_PROGRAM_FAILED
			}
		}
		inst.enqueueWrite(contracts.VMToVoss{
			Type:  "reply",
			ID:    id,
			OK:    false,
			Error: &shape,
		})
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
