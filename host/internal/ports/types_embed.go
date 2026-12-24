// Package ports holds what the application offers and what it needs. This file holds the types a skill is written against.
package ports

import _ "embed"

// TypesDTS is babavoss.d.ts, as `babavoss types` prints it.
//
//go:embed babavoss.d.ts
var TypesDTS string
