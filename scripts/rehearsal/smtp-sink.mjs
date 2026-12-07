// A throwaway SMTP server for the install rehearsal. It accepts any mail and
// writes each message to <dir>/<n>.eml so the rehearsal can read the sign-in
// link the way a person would from their inbox. The app only sends mail over
// TLS, so it offers STARTTLS with the certificate and key it is given.
//
//   node smtp-sink.mjs <port> <dir> <cert.pem> <key.pem>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { TLSSocket, createSecureContext } from 'node:tls'

const [portArg, dir, certFile, keyFile] = process.argv.slice(2)

const secureContext = createSecureContext({
  cert: readFileSync(certFile),
  key: readFileSync(keyFile),
})

let count = 0

mkdirSync(dir, { recursive: true })

function serve(socket) {
  let data = false
  let body = ''
  let buffer = ''

  socket.on('data', (chunk) => {
    buffer += chunk.toString('utf8')

    for (;;) {
      if (data) {
        const end = buffer.indexOf('\r\n.\r\n')

        if (end === -1) return
        body += buffer.slice(0, end)
        buffer = buffer.slice(end + 5)
        data = false
        writeFileSync(join(dir, `${++count}.eml`), body)
        body = ''
        socket.write('250 queued\r\n')
        continue
      }

      const eol = buffer.indexOf('\r\n')

      if (eol === -1) return

      const verb = buffer.slice(0, 4).toUpperCase()

      buffer = buffer.slice(eol + 2)

      if (verb === 'EHLO') socket.write('250-sink\r\n250 STARTTLS\r\n')
      else if (verb === 'HELO') socket.write('250 sink\r\n')
      else if (verb === 'STAR') {
        socket.write('220 go ahead\r\n')
        socket.removeAllListeners('data')

        const secure = new TLSSocket(socket, { isServer: true, secureContext })

        secure.on('error', () => undefined)
        serve(secure)

        return
      } else if (verb === 'DATA') {
        data = true
        socket.write('354 go ahead\r\n')
      } else if (verb === 'QUIT') socket.end('221 bye\r\n')
      else socket.write('250 ok\r\n')
    }
  })
  socket.on('error', () => undefined)
}

createServer((socket) => {
  socket.write('220 sink ESMTP\r\n')
  serve(socket)
}).listen(Number(portArg), '127.0.0.1')
