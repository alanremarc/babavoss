// Disposable certificates and a private Chrome trust database for local transport tests.
import { chmodSync, mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

function invoke(cwd: string, cmd: string[]) {
  const result = Bun.spawnSync(cmd, { cwd })
  if (result.exitCode !== 0) throw Error(result.stderr.toString())
}

export function testIdentity(dir: string, hostname = "voss.localhost") {
  mkdirSync(dir, { mode: 0o700 })
  const config = join(dir, "test.cnf")
  writeFileSync(
    config,
    `[req]
prompt=no
distinguished_name=name
[name]
CN=Voss disposable test
[authority]
basicConstraints=critical,CA:TRUE,pathlen:0
keyUsage=critical,keyCertSign,cRLSign
subjectKeyIdentifier=hash
[server]
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=DNS:${hostname}
authorityKeyIdentifier=keyid
`
  )
  const req = ["openssl", "req", "-new", "-newkey", "rsa:2048", "-nodes", "-config", config]
  invoke(dir, [...req, "-x509", "-days", "2", "-extensions", "authority", "-keyout", "ca.key", "-out", "ca.pem"])
  invoke(dir, [...req, "-subj", "/CN=" + hostname, "-keyout", "key.pem", "-out", "leaf.csr"])
  invoke(dir, [
    "openssl",
    "x509",
    "-req",
    "-in",
    "leaf.csr",
    "-CA",
    "ca.pem",
    "-CAkey",
    "ca.key",
    "-CAcreateserial",
    "-days",
    "1",
    "-extfile",
    config,
    "-extensions",
    "server",
    "-out",
    "cert.pem",
  ])
  chmodSync(join(dir, "key.pem"), 0o600)
  return { cert: join(dir, "cert.pem"), key: join(dir, "key.pem"), ca: join(dir, "ca.pem") }
}

export function unusedPort() {
  const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } })
  const port = String(listener.port)
  listener.stop(true)
  return port
}

export function testBrowserHome(data: string) {
  if (process.platform !== "linux") throw Error("The isolated Chrome NSS test requires Linux")
  const home = join(data, "desktop")
  const db = join(home, ".pki/nssdb")
  mkdirSync(db, { recursive: true })
  const dir = join(data, "https")
  const { ca } = testIdentity(dir)
  writeFileSync(join(dir, "address"), "voss.localhost:" + unusedPort())
  invoke(home, ["certutil", "-N", "-d", "sql:" + db, "--empty-password"])
  invoke(home, ["certutil", "-A", "-d", "sql:" + db, "-n", "Voss disposable test", "-t", "C,,", "-i", ca])
  return {
    ...process.env,
    HOME: home,
    XDG_DATA_HOME: join(home, ".local/share"),
    XDG_CONFIG_HOME: join(home, ".config"),
    XDG_CACHE_HOME: join(home, ".cache"),
  }
}
