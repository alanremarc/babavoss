// Package skills contains the portable, source-only skills shipped with the Voss player.
package skills

import "embed"

//go:embed voss/SKILL.md voss-install/SKILL.md voss-install/references/*.md voss-install/scripts/*.sh
//go:embed baba-writer/SKILL.md baba-writer/references/*.md baba-ui/SKILL.md baba-ui/references/*.md baba-ui/assets/starter/*.html baba-ui/assets/starter/*.tsx baba-ui/assets/starter/*.json
//go:embed skill-writer/SKILL.md skill-writer/references/*.md
var Files embed.FS
