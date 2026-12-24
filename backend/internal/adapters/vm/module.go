// Turns a firmware file from an ES module into a script a VM can run.
package vm

import (
	"fmt"
	"regexp"
)

var (
	reImportMetaURL = regexp.MustCompile(`\bimport\.meta\.url\b`)
	reImportMeta    = regexp.MustCompile(`\bimport\.meta\b`)
	reExportBraces  = regexp.MustCompile(`(?m)^\s*export\s+\{[^}]*\}\s*;?\s*$`)
	reExportDefault = regexp.MustCompile(`(?m)^\s*export\s+default\s+`)
	reExportDecl    = regexp.MustCompile(`(?m)^\s*export\s+((?:async\s+)?(?:function|const|let|var|class)\b)`)

	reImportFrom = regexp.MustCompile(`(?m)(?:^|;)\s*(?:import\b[^;"'()]*|export\b[^;"'()]*\bfrom\s*)["']([^"'\n]+)["']`)
)

// prepareModuleForSandbox converts a built ES module into a script executable inside the QuickJS global sandbox.
func prepareModuleForSandbox(code string) string {
	out := reImportMetaURL.ReplaceAllString(code, `"http://firmware.local/firmware.js"`)
	out = reImportMeta.ReplaceAllString(out, `({ url: "http://firmware.local/firmware.js" })`)
	out = reExportBraces.ReplaceAllString(out, "")
	out = reExportDefault.ReplaceAllString(out, "")
	out = reExportDecl.ReplaceAllString(out, "$1")
	return out
}

// explainFailure says why code could not be evaluated. A script cannot import, so an import is the reason when there is
// one. It is looked for only after a failure, since the same words may stand inside a string.
func explainFailure(code string, failure error) error {
	if imported := reImportFrom.FindStringSubmatch(code); imported != nil {
		return fmt.Errorf("the firmware must be one file, and it imports %q", imported[1])
	}
	return failure
}
