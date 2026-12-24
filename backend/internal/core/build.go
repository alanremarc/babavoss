// Pure rule for a program's build: what in its folder is no part of it.
package core

// SkippedInBuild says whether a file or folder of a dist folder is no part of the program.
func SkippedInBuild(name string) bool {
	return name == "node_modules" || name == ".git"
}
