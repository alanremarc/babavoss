// Host calls on blueprint state: the state a blueprint shares between its babas in one home. No skill declares them.
package contracts

const (
	CapBlueprintRead  CapabilityName = "host.blueprint.read"
	CapBlueprintWrite CapabilityName = "host.blueprint.write"
	CapBlueprintWatch CapabilityName = "host.blueprint.watch"
)

// BlueprintWriteResult is the result of host.blueprint.write: the version the state has now.
type BlueprintWriteResult struct {
	Version string `json:"version"`
}
