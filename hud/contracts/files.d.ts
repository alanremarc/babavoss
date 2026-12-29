// Files other than code that a baba can import.
declare module "*.css"
declare module "*?raw" {
  const text: string
  export default text
}
declare module "*.svg" {
  const url: string
  export default url
}
declare module "*.png" {
  const url: string
  export default url
}
declare module "*.jpg" {
  const url: string
  export default url
}
declare module "*.webp" {
  const url: string
  export default url
}
