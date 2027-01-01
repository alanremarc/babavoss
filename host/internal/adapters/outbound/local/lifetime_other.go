// Leaves a program as it is on systems that cannot tie it to the life of Voss.

//go:build !linux

package local

import "os/exec"

func endWithVoss(*exec.Cmd) (release func()) { return func() {} }
