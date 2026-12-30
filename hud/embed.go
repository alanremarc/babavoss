// Package hud embeds the personal browser, SDK and conventional stylesheet.
package hud

import "embed"

//go:embed views/access.html all:dist ui/voss.css
var Files embed.FS
