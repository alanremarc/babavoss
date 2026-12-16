// Language detection from file name and extension: maps paths to highlight.js grammar ids, display labels, tab widths,
// and optional rich preview modes (Markdown and SVG).
import { basename, extname } from "node:path"

export type LanguageInfo = {
  /** highlight.js grammar id (or "plaintext"). */
  id: string
  /** Human-readable label shown in the header and status footer. */
  label: string
  /** Preferred visual tab width for indentation readability. */
  tabSize: number
  /** Optional rich preview lens alongside the syntax-highlighted source. */
  previewable?: "markdown" | "svg"
}

const EXACT_FILES: Record<string, LanguageInfo> = {
  dockerfile: { id: "dockerfile", label: "Dockerfile", tabSize: 2 },
  containerfile: { id: "dockerfile", label: "Containerfile", tabSize: 2 },
  makefile: { id: "makefile", label: "Makefile", tabSize: 4 },
  gnumakefile: { id: "makefile", label: "Makefile", tabSize: 4 },
  "cmakelists.txt": { id: "cmake", label: "CMake", tabSize: 2 },
  gemfile: { id: "ruby", label: "Ruby", tabSize: 2 },
  rakefile: { id: "ruby", label: "Ruby", tabSize: 2 },
  justfile: { id: "makefile", label: "Justfile", tabSize: 2 },
  "bun.lock": { id: "json", label: "JSONC", tabSize: 2 },
  "cargo.lock": { id: "ini", label: "TOML", tabSize: 2 },
  "flake.lock": { id: "json", label: "JSON", tabSize: 2 },
  ".bashrc": { id: "bash", label: "Bash", tabSize: 2 },
  ".zshrc": { id: "bash", label: "Zsh", tabSize: 2 },
  ".profile": { id: "bash", label: "Shell", tabSize: 2 },
  ".editorconfig": { id: "ini", label: "EditorConfig", tabSize: 2 },
  ".gitconfig": { id: "ini", label: "Git Config", tabSize: 2 },
  ".gitignore": { id: "bash", label: "Git Ignore", tabSize: 2 },
  ".gitattributes": { id: "bash", label: "Git Attributes", tabSize: 2 },
  ".dockerignore": { id: "bash", label: "Docker Ignore", tabSize: 2 },
  ".npmignore": { id: "bash", label: "NPM Ignore", tabSize: 2 },
  ".prettierrc": { id: "json", label: "JSON", tabSize: 2 },
  ".eslintrc": { id: "json", label: "JSON", tabSize: 2 },
  ".env": { id: "properties", label: "Env", tabSize: 2 },
}

const EXTENSIONS: Record<string, LanguageInfo> = {
  ".ts": { id: "typescript", label: "TypeScript", tabSize: 2 },
  ".mts": { id: "typescript", label: "TypeScript", tabSize: 2 },
  ".cts": { id: "typescript", label: "TypeScript", tabSize: 2 },
  ".tsx": { id: "typescript", label: "TSX", tabSize: 2 },
  ".js": { id: "javascript", label: "JavaScript", tabSize: 2 },
  ".mjs": { id: "javascript", label: "JavaScript", tabSize: 2 },
  ".cjs": { id: "javascript", label: "JavaScript", tabSize: 2 },
  ".jsx": { id: "javascript", label: "JSX", tabSize: 2 },
  ".json": { id: "json", label: "JSON", tabSize: 2 },
  ".jsonc": { id: "json", label: "JSONC", tabSize: 2 },
  ".json5": { id: "javascript", label: "JSON5", tabSize: 2 },
  ".jsonl": { id: "json", label: "JSON Lines", tabSize: 2 },
  ".md": { id: "markdown", label: "Markdown", tabSize: 2, previewable: "markdown" },
  ".markdown": { id: "markdown", label: "Markdown", tabSize: 2, previewable: "markdown" },
  ".mdx": { id: "markdown", label: "MDX", tabSize: 2, previewable: "markdown" },
  ".html": { id: "xml", label: "HTML", tabSize: 2 },
  ".htm": { id: "xml", label: "HTML", tabSize: 2 },
  ".xml": { id: "xml", label: "XML", tabSize: 2 },
  ".svg": { id: "xml", label: "SVG", tabSize: 2, previewable: "svg" },
  ".css": { id: "css", label: "CSS", tabSize: 2 },
  ".scss": { id: "scss", label: "SCSS", tabSize: 2 },
  ".less": { id: "less", label: "Less", tabSize: 2 },
  ".sh": { id: "bash", label: "Shell", tabSize: 2 },
  ".bash": { id: "bash", label: "Bash", tabSize: 2 },
  ".zsh": { id: "bash", label: "Zsh", tabSize: 2 },
  ".fish": { id: "bash", label: "Fish", tabSize: 2 },
  ".py": { id: "python", label: "Python", tabSize: 4 },
  ".pyi": { id: "python", label: "Python Stub", tabSize: 4 },
  ".rs": { id: "rust", label: "Rust", tabSize: 4 },
  ".go": { id: "go", label: "Go", tabSize: 4 },
  ".sql": { id: "sql", label: "SQL", tabSize: 2 },
  ".yaml": { id: "yaml", label: "YAML", tabSize: 2 },
  ".yml": { id: "yaml", label: "YAML", tabSize: 2 },
  ".toml": { id: "ini", label: "TOML", tabSize: 2 },
  ".ini": { id: "ini", label: "INI", tabSize: 2 },
  ".cfg": { id: "ini", label: "Config", tabSize: 2 },
  ".conf": { id: "nginx", label: "Config", tabSize: 2 },
  ".properties": { id: "properties", label: "Properties", tabSize: 2 },
  ".env": { id: "properties", label: "Env", tabSize: 2 },
  ".c": { id: "c", label: "C", tabSize: 4 },
  ".h": { id: "c", label: "C Header", tabSize: 4 },
  ".cc": { id: "cpp", label: "C++", tabSize: 4 },
  ".cpp": { id: "cpp", label: "C++", tabSize: 4 },
  ".hpp": { id: "cpp", label: "C++ Header", tabSize: 4 },
  ".cs": { id: "csharp", label: "C#", tabSize: 4 },
  ".java": { id: "java", label: "Java", tabSize: 4 },
  ".kt": { id: "kotlin", label: "Kotlin", tabSize: 4 },
  ".swift": { id: "swift", label: "Swift", tabSize: 4 },
  ".rb": { id: "ruby", label: "Ruby", tabSize: 2 },
  ".php": { id: "php", label: "PHP", tabSize: 4 },
  ".lua": { id: "lua", label: "Lua", tabSize: 2 },
  ".graphql": { id: "graphql", label: "GraphQL", tabSize: 2 },
  ".diff": { id: "diff", label: "Diff", tabSize: 2 },
  ".patch": { id: "diff", label: "Patch", tabSize: 2 },
  ".nix": { id: "nix", label: "Nix", tabSize: 2 },
  ".proto": { id: "protobuf", label: "Protobuf", tabSize: 2 },
  ".cmake": { id: "cmake", label: "CMake", tabSize: 2 },
  ".ps1": { id: "powershell", label: "PowerShell", tabSize: 4 },
  ".ex": { id: "elixir", label: "Elixir", tabSize: 2 },
  ".exs": { id: "elixir", label: "Elixir", tabSize: 2 },
  ".scala": { id: "scala", label: "Scala", tabSize: 2 },
  ".dart": { id: "dart", label: "Dart", tabSize: 2 },
  ".http": { id: "http", label: "HTTP", tabSize: 2 },
  ".mk": { id: "makefile", label: "Makefile", tabSize: 4 },
  ".txt": { id: "plaintext", label: "Plain text", tabSize: 2 },
  ".log": { id: "plaintext", label: "Log", tabSize: 2 },
  ".csv": { id: "plaintext", label: "CSV", tabSize: 2 },
  ".tsv": { id: "plaintext", label: "TSV", tabSize: 4 },
}

const PLAIN: LanguageInfo = { id: "plaintext", label: "Plain text", tabSize: 2 }

/** Resolves syntax grammar, display label, tab size, and optional preview lens for a file path. */
export function detectLanguage(filePath: string): LanguageInfo {
  const name = basename(filePath).toLowerCase()

  if (EXACT_FILES[name]) return EXACT_FILES[name]
  if (name.startsWith(".env.")) return { id: "properties", label: "Env", tabSize: 2 }
  if (name.startsWith("dockerfile.")) return { id: "dockerfile", label: "Dockerfile", tabSize: 2 }
  if (name.endsWith(".d.ts") || name.endsWith(".d.mts") || name.endsWith(".d.cts")) {
    return { id: "typescript", label: "TypeScript Declaration", tabSize: 2 }
  }

  const ext = extname(name)

  if (ext && EXTENSIONS[ext]) return EXTENSIONS[ext]

  return PLAIN
}
