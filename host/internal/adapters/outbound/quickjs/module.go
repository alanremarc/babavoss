// Turns a program.js that was built as an ES module into a script that a VM can run.
package quickjs

import (
	"regexp"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

var (
	importMetaURLRe = regexp.MustCompile(`\bimport\.meta\.url\b`)
	importMetaRe    = regexp.MustCompile(`\bimport\.meta\b`)
	exportBracesRe  = regexp.MustCompile(`(?m)^\s*export\s+\{[^}]*\}\s*;?\s*$`)
	exportDefaultRe = regexp.MustCompile(`(?m)^\s*export\s+default\s+`)
	exportDeclRe    = regexp.MustCompile(`(?m)^\s*export\s+((?:async\s+)?(?:function|const|let|var|class)\b)`)

	importFromRe = regexp.MustCompile(`(?m)(?:^|;)\s*(?:import\b[^;"'()]*|export\b[^;"'()]*\bfrom\s*)["']([^"'\n]+)["']`)
)

// asScript removes the exports of a built module, which nothing reads.
func asScript(code string) string {
	code = importMetaURLRe.ReplaceAllString(code, `"http://program.local/program.js"`)
	code = importMetaRe.ReplaceAllString(code, `({ url: "http://program.local/program.js" })`)
	code = exportBracesRe.ReplaceAllString(code, "")
	code = exportDefaultRe.ReplaceAllString(code, "")
	return exportDeclRe.ReplaceAllString(code, "$1")
}

// explainLoadFailure says why code could not be loaded. A script cannot import, so an import is the reason when there is
// one. It is looked for only after a failure, since the same words may stand inside a string.
func explainLoadFailure(code string, failure error) error {
	if imported := importFromRe.FindStringSubmatch(code); imported != nil {
		return domain.NewError(domain.E_PROGRAM, "program.js must be one file, and it imports %q", imported[1])
	}
	return domain.NewError(domain.E_PROGRAM, "program.js failed to load: %v", failure)
}
