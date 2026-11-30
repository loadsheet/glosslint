// A shared glossary travels in the link's #fragment, deflated and base64url-encoded. Browsers never send the fragment
// to a server, so the text goes only where the link goes.
const FORMAT = 'deflate-raw'

export async function pack(text: string) {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream(FORMAT))
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export async function unpack(packed: string) {
  const binary = atob(packed.replaceAll('-', '+').replaceAll('_', '/'))
  const stream = new Blob([Uint8Array.from(binary, char => char.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream(FORMAT))
  return new Response(stream).text()
}
