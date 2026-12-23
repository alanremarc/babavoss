// Pure measures of a view as an agent reads it: how big and how deep its facts or the parts of its text are, and which actions lack a description.
package core

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"reflect"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// ViewQualityMetrics captures lightweight structural metrics of a BabaView without storing payloads.
type ViewQualityMetrics struct {
	MaxFactBytes        int
	MaxFactDepth        int
	FactsHash           string
	UndocumentedActions int
}

// isUIRoute reports whether route is a dedicated browser UI route excluded from agent-read lints.
func isUIRoute(route string) bool {
	return route == "/ui" || strings.HasPrefix(route, "/ui/")
}

func valueNestingDepth(v any) int {
	if v == nil {
		return 0
	}
	rv := reflect.ValueOf(v)
	switch rv.Kind() {
	case reflect.Slice, reflect.Array:
		maxChild := 0
		for i := range rv.Len() {
			if d := valueNestingDepth(rv.Index(i).Interface()); d > maxChild {
				maxChild = d
			}
		}
		return 1 + maxChild
	case reflect.Map:
		maxChild := 0
		iter := rv.MapRange()
		for iter.Next() {
			if d := valueNestingDepth(iter.Value().Interface()); d > maxChild {
				maxChild = d
			}
		}
		return 1 + maxChild
	default:
		return 0
	}
}

// InspectViewMetrics computes deterministic baba-output quality metrics from a BabaView.
func InspectViewMetrics(view contracts.BabaView) ViewQualityMetrics {
	var out ViewQualityMetrics
	if said := SaidParts(view); len(said) > 0 {
		// An agent reads the text of such a view, not its facts: a part is what a later read sends again whole.
		sum := sha256.New()
		for _, part := range said {
			if len(part.Said) > out.MaxFactBytes {
				out.MaxFactBytes = len(part.Said)
			}
			sum.Write([]byte(part.Key + "\x00" + part.Said + "\x00"))
		}
		out.FactsHash = hex.EncodeToString(sum.Sum(nil)[:6])
	} else if len(view.Facts) > 0 {
		for _, v := range view.Facts {
			if raw, err := json.Marshal(v); err == nil && len(raw) > out.MaxFactBytes {
				out.MaxFactBytes = len(raw)
			}
			if d := valueNestingDepth(v); d > out.MaxFactDepth {
				out.MaxFactDepth = d
			}
		}
		if raw, err := json.Marshal(view.Facts); err == nil && len(raw) > 0 {
			sum := sha256.Sum256(raw)
			out.FactsHash = hex.EncodeToString(sum[:6])
		}
	}
	for _, h := range view.Actions {
		if strings.TrimSpace(h.Description) == "" {
			out.UndocumentedActions++
		}
	}
	return out
}
