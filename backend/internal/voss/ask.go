// What the voss asks of a VM: to boot, a view, an action, and the body.
package voss

import (
	"cmp"
	"context"
	"fmt"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// ask makes one request of a VM and waits for its answer, at most askTimeout. On behalf of op, it names the request as
// the cause of the host calls it leads to, and time spent waiting for the person does not count.
func ask[T any](
	ctx context.Context,
	v *Voss,
	op *operation,
	vm contracts.VM,
	cause contracts.CallCause,
	request func(ctx context.Context, cause *contracts.CallCause) (T, error),
) (T, error) {
	var named *contracts.CallCause
	if op != nil {
		cause.ID, cause.Actor = v.nextID("rpc"), op.actor
		named = &cause
		op.asked(cause.ID)
		defer op.answered()
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()

	type answer struct {
		value T
		err   error
	}
	answered := make(chan answer, 1)
	go func() {
		value, err := request(ctx, named)
		answered <- answer{value, err}
	}()

	timer := time.NewTimer(v.askTimeout)
	defer timer.Stop()
	for {
		select {
		case got := <-answered:
			return got.value, got.err
		case <-timer.C:
			if left := op.remaining(v.askTimeout); left > 0 {
				timer.Reset(left)
				continue
			}
			err := fmt.Errorf("the VM %s did not answer in time", vm.ID())
			v.logf("%v", err)
			var none T
			return none, err
		}
	}
}

// timed is an answer with the time the firmware was given for the request.
type timed[T any] struct {
	value T
	at    time.Time
}

// askView asks for the view at route, "/" when it is empty, and completes what the firmware left out. at is the time the
// firmware was given for it.
func (v *Voss) askView(ctx context.Context, op *operation, vm contracts.VM, route string) (view contracts.BabaView, at time.Time, err error) {
	route = cmp.Or(route, "/")
	answer, err := ask(ctx, v, op, vm, contracts.CallCause{Route: route},
		func(ctx context.Context, cause *contracts.CallCause) (timed[contracts.BabaView], error) {
			view, at, err := vm.View(ctx, route, cause)
			return timed[contracts.BabaView]{view, at}, err
		})
	if err != nil {
		return contracts.BabaView{}, time.Time{}, err
	}
	view = answer.value
	view.Route = cmp.Or(view.Route, route)
	if view.Facts == nil {
		view.Facts = map[string]any{}
	}
	if view.Actions == nil {
		view.Actions = []contracts.ActionDescriptor{}
	}
	return view, answer.at, nil
}

// askAct runs an action. at is the time the firmware was given for it.
func (v *Voss) askAct(ctx context.Context, op *operation, vm contracts.VM, req actRequest) (result contracts.ActResult, at time.Time, err error) {
	answer, err := ask(ctx, v, op, vm, contracts.CallCause{Action: req.action, Route: req.route},
		func(ctx context.Context, cause *contracts.CallCause) (timed[contracts.ActResult], error) {
			result, at, err := vm.Act(ctx, req.action, req.payload, req.route, cause)
			return timed[contracts.ActResult]{result, at}, err
		})
	return answer.value, answer.at, err
}

func (v *Voss) askDump(ctx context.Context, vm contracts.VM) (any, error) {
	return ask(ctx, v, nil, vm, contracts.CallCause{},
		func(ctx context.Context, _ *contracts.CallCause) (any, error) { return vm.Dump(ctx) })
}

// askBoot has the firmware meet the body it goes on from, or make the first one when found is nil.
func (v *Voss) askBoot(ctx context.Context, vm contracts.VM, found *contracts.Found) error {
	_, err := ask(ctx, v, nil, vm, contracts.CallCause{},
		func(ctx context.Context, _ *contracts.CallCause) (struct{}, error) {
			return struct{}{}, vm.Boot(ctx, found)
		})
	return err
}
