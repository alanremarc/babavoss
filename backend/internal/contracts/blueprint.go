// Blueprint state: what a home keeps for all babas of one blueprint, and the result of writing it.
package contracts

// BlueprintWriteResult is the result of host.blueprint.write: the version the state has now.
type BlueprintWriteResult struct {
	Version string `json:"version"`
}

// BlueprintState is the state a blueprint shares between its babas in one home. Version changes with the content, so a
// write that names an older version is refused.
type BlueprintState struct {
	State   any    `json:"state"`
	Version string `json:"version"`
}
