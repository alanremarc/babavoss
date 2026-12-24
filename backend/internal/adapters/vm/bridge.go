// The native functions by which the bootstrap of a VM reaches the voss.
package vm

import (
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"time"

	"github.com/fastschema/qjs"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// registerBridge gives the bootstrap its native functions. It keeps them to itself and deletes them from globalThis.
func (inst *qjsInstance) registerBridge(qctx *qjs.Context) {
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
		if len(args) < 4 {
			return
		}
		id, ok, payload := readString(args[0]), args[1].Bool(), readString(args[2])
		at := time.UnixMilli(args[3].Int64())
		if ok {
			if payload == "undefined" { // a value that JSON has no form for, such as a function
				payload = ""
			}
			inst.takeReply(id, firmwareReply{at: at, result: json.RawMessage(payload)})
			return
		}
		shape := contracts.HostErrorShape{Message: "the firmware failed"}
		_ = json.Unmarshal([]byte(payload), &shape)
		if shape.Code == "" {
			shape.Code = contracts.E_FIRMWARE_FAILED
		}
		inst.takeReply(id, firmwareReply{at: at, err: contracts.FirmwareError{Shape: shape}})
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

// runStart is what the bootstrap begins with: the time while the firmware loads, and the seed of its stream of chance.
func (inst *qjsInstance) runStart() string {
	sum := sha256.Sum256([]byte(inst.spec.Seed))
	start := struct {
		Now  int64     `json:"now"`
		Seed [4]uint32 `json:"seed"`
	}{Now: inst.spec.StartedAt.UnixMilli()}
	for i := range start.Seed {
		start.Seed[i] = binary.LittleEndian.Uint32(sum[i*4:])
	}
	raw, _ := json.Marshal(start) // never fails
	return string(raw)
}
