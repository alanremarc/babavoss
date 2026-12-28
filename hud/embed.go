// Package hud embeds the personal browser, SDK and conventional stylesheet.
package hud

import "embed"

//go:embed views/player.html views/player.js adapters/sdk.js ui/voss.css
var Files embed.FS
