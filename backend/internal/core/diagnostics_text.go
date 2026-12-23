// How a diagnostic report reads in the CLI.
package core

import (
	"fmt"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// FormatDiagnosticReport renders a DiagnosticReport as compact human/CLI text.
func FormatDiagnosticReport(report contracts.DiagnosticReport) string {
	lines := []string{
		fmt.Sprintf(
			"audit events: %d (view=%d, act=%d, call=%d, baba=%d)",
			report.TotalEvents,
			report.ByKind[contracts.AuditKindView],
			report.ByKind[contracts.AuditKindAct],
			report.ByKind[contracts.AuditKindCall],
			report.ByKind[contracts.AuditKindBaba],
		),
	}

	if len(report.Findings) == 0 {
		lines = append(lines, "health: clean (no issues flagged)")
		return strings.Join(lines, "\n")
	}

	lines = append(lines, fmt.Sprintf("findings (%d):", len(report.Findings)))
	for _, f := range report.Findings {
		lines = append(lines, fmt.Sprintf("  [%s] %s (%s): %s", f.Severity, f.Skill, f.Kind, f.Message))
	}

	return strings.Join(lines, "\n")
}
