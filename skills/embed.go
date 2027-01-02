// Package skills contains the portable, source-only skills shipped with the Voss player.
package skills

import "embed"

//go:embed voss-face/SKILL.md voss-face/face.ts voss-face/references/*.md voss-face/babas/face/*.tsx voss-face/babas/face/*.ts voss-face/babas/face/*.css voss-face/babas/face/*.json
//go:embed voss/SKILL.md voss-install/SKILL.md voss-install/references/*.md voss-install/scripts/*.sh
//go:embed babavoss/SKILL.md babavoss/references/*.md babavoss/assets/*/*.tsx babavoss/assets/*/*.json
//go:embed babavoss/references/voss.d.ts babavoss/babas/design-system/*.tsx babavoss/babas/design-system/*.ts babavoss/babas/design-system/*.json babavoss/babas/design-system/examples/*.tsx
//go:embed skill-writer/SKILL.md skill-writer/references/*.md
var Files embed.FS
