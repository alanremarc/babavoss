// Fallback process CPU time sampler on non-Unix platforms.
//go:build !unix

package voss

import "time"

func sampleProcessCPUTime() time.Duration {
	return 0
}
