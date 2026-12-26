'use strict'

/**
 * Thinking 本地启动器（由 scripts/build-exe.mjs 打包进 Thinking.exe）
 *
 * 职责：
 * 1. 从内嵌的 app.zip 读取生产构建产物，在内存中提供静态文件服务；
 * 2. 固定使用 5173 端口（与 `npm run dev` 同源，浏览器里已有的 IndexedDB 文档可直接沿用）；
 *    若端口被占用，先探测是否为 Thinking 自身（例如开发服务器或已启动的实例），是则直接打开浏览器；
 * 3. 打开系统默认浏览器；
 * 4. 通过 /__alive（SSE）感知页面是否存在：所有页面关闭约 8 秒后自动退出，不留后台进程。
 *
 * 该脚本运行在 Node SEA 中，必须打包为 CommonJS。
 */

const http = require('node:http')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { unzipSync } = require('fflate')

const HOST = '127.0.0.1'
const DEFAULT_PORT = 5173
const PORT_SCAN_LIMIT = 30
const IDLE_EXIT_MS = 8000
const NO_CLIENT_EXIT_MS = 120000
const ALIVE_PING_MS = 15000
const LOG_PATH = path.join(os.tmpdir(), 'Thinking-launcher.log')

const argv = process.argv.slice(1)

function flagValue(prefix) {
  const hit = argv.find((item) => typeof item === 'string' && item.startsWith(prefix))
  return hit ? hit.slice(prefix.length) : null
}

const noOpen = argv.includes('--no-open')
const distDir = flagValue('--dist=')
const portArg = Number(flagValue('--port='))
const startPort = Number.isInteger(portArg) && portArg > 0 && portArg < 65536 ? portArg : DEFAULT_PORT

function log(message) {
  try {
    fs.appendFileSync(LOG_PATH, '[' + new Date().toISOString() + '] ' + message + '\n')
  } catch {
    // 写日志失败不影响启动
  }
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm'
}

function mimeOf(pathname) {
  return MIME_TYPES[path.extname(pathname).toLowerCase()] || 'application/octet-stream'
}

/** 读取应用资源：正式 exe 从内嵌 zip 读取；开发时可用 --dist=dist 直接读磁盘 */
function loadFiles() {
  const files = new Map()
  if (distDir) {
    const root = path.resolve(distDir)
    const walk = (dir, prefix) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        const rel = prefix ? prefix + '/' + entry.name : entry.name
        if (entry.isDirectory()) walk(full, rel)
        else if (entry.isFile()) files.set('/' + rel, fs.readFileSync(full))
      }
    }
    walk(root, '')
  } else {
    const sea = require('node:sea')
    if (typeof sea.isSea !== 'function' || !sea.isSea()) {
      throw new Error('缺少内嵌应用资源，请通过 Thinking.exe 启动')
    }
    const raw = Buffer.from(sea.getAsset('app.zip'))
    const entries = unzipSync(new Uint8Array(raw))
    for (const name of Object.keys(entries)) {
      if (name.endsWith('/')) continue
      files.set('/' + name.replace(/^\/+/, ''), Buffer.from(entries[name]))
    }
  }

  const html = files.get('/index.html')
  if (!html) throw new Error('应用资源缺少 index.html')
  // 注入存活探针：页面打开时与本地服务保持一条 SSE 连接，关闭后服务端自动退出
  const aliveScript =
    "<script>(function(){try{new EventSource('/__alive')}catch(e){}})();</script>"
  const injected = Buffer.from(html.toString('utf8').replace('</body>', aliveScript + '</body>'))
  files.set('/index.html', injected)
  return files
}

function createHandler(files) {
  const indexBody = files.get('/index.html')

  let aliveClients = 0
  let hasConnected = false
  let idleTimer = null

  function shutdown(reason) {
    log('退出：' + reason)
    try {
      server.close()
    } catch {
      // ignore
    }
    process.exit(0)
  }

  function scheduleIdleExit() {
    if (!hasConnected) return
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = setTimeout(() => {
      idleTimer = null
      if (aliveClients <= 0) shutdown('所有页面已关闭')
    }, IDLE_EXIT_MS)
  }

  function handleAlive(req, res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    })
    res.write(': connected\n\n')

    aliveClients += 1
    hasConnected = true
    if (idleTimer) {
      clearTimeout(idleTimer)
      idleTimer = null
    }

    const ping = setInterval(() => {
      try {
        res.write(': ping\n\n')
      } catch {
        // 连接已断开时由 close 事件清理
      }
    }, ALIVE_PING_MS)
    if (typeof ping.unref === 'function') ping.unref()

    let closed = false
    const onClose = () => {
      if (closed) return
      closed = true
      clearInterval(ping)
      aliveClients = Math.max(0, aliveClients - 1)
      if (aliveClients === 0) scheduleIdleExit()
    }
    res.on('close', onClose)
    res.on('error', onClose)
  }

  function sendText(req, res, status, text, extraHeaders) {
    const body = Buffer.from(text, 'utf8')
    res.writeHead(
      status,
      Object.assign(
        {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Length': body.length,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff'
        },
        extraHeaders || {}
      )
    )
    if (req.method === 'HEAD') res.end()
    else res.end(body)
  }

  const handler = (req, res) => {
    let pathname
    try {
      pathname = decodeURIComponent(new URL(req.url || '/', 'http://127.0.0.1').pathname)
    } catch {
      sendText(req, res, 400, 'Bad Request')
      return
    }

    if (pathname === '/__alive') {
      handleAlive(req, res)
      return
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendText(req, res, 405, 'Method Not Allowed', { Allow: 'GET, HEAD' })
      return
    }

    if (pathname === '/favicon.ico' && !files.has(pathname)) {
      res.writeHead(204, { 'Cache-Control': 'no-store' })
      res.end()
      return
    }

    let targetKey = pathname
    let body = files.get(pathname)
    if (!body && !path.extname(pathname)) {
      // SPA 路由回退到入口页
      targetKey = '/index.html'
      body = indexBody
    }
    if (!body) {
      sendText(req, res, 404, 'Not Found')
      return
    }

    const isIndex = targetKey === '/index.html'
    const isHashedAsset = targetKey.startsWith('/assets/')
    res.writeHead(200, {
      'Content-Type': mimeOf(targetKey),
      'Content-Length': body.length,
      'Cache-Control': isIndex
        ? 'no-store'
        : isHashedAsset
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff'
    })
    if (req.method === 'HEAD') res.end()
    else res.end(body)
  }

  let server
  return {
    createServer() {
      server = http.createServer(handler)
      return server
    },
    armNoClientExit() {
      setTimeout(() => {
        if (!hasConnected) shutdown('长时间未检测到已打开的页面')
      }, NO_CLIENT_EXIT_MS)
    }
  }
}

function probeExisting(port) {
  return new Promise((resolve) => {
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    const req = http.get(
      { host: HOST, port, path: '/', timeout: 1600, headers: { Connection: 'close' } },
      (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => {
          body += chunk
          if (body.length > 16384) req.destroy()
        })
        res.on('end', () => {
          finish(res.statusCode === 200 && /<title>\s*Thinking/i.test(body))
        })
        res.on('error', () => finish(false))
      }
    )
    req.on('timeout', () => {
      req.destroy()
      finish(false)
    })
    req.on('error', () => finish(false))
  })
}

function openBrowser(url) {
  if (noOpen) return
  try {
    const child = spawn('cmd.exe', ['/d', '/c', 'start', '', url], {
      windowsHide: true,
      detached: true,
      stdio: 'ignore'
    })
    child.on('error', (err) => log('打开浏览器失败: ' + err.message))
    child.unref()
  } catch (err) {
    log('打开浏览器失败: ' + err.message)
  }
}

function fail(message, err) {
  log(message + (err ? ': ' + (err.stack || err.message || String(err)) : ''))
  process.exit(1)
}

function main() {
  log('启动：' + JSON.stringify(argv))
  let files
  try {
    files = loadFiles()
  } catch (err) {
    fail('加载应用资源失败', err)
    return
  }

  const app = createHandler(files)
  const server = app.createServer()

  server.on('error', async (err) => {
    if (err && err.code === 'EADDRINUSE') {
      const busyPort = currentPort
      // 端口被占用：先判断是不是 Thinking 自身（开发服务器或已启动的实例）
      const isThinking = await probeExisting(busyPort)
      if (isThinking) {
        log('端口 ' + busyPort + ' 已有 Thinking 实例/开发服务，直接打开页面')
        openBrowser('http://' + HOST + ':' + busyPort + '/')
        process.exit(0)
      }
      if (attempt + 1 > PORT_SCAN_LIMIT) {
        fail('没有可用端口（从 ' + startPort + ' 起扫描 ' + PORT_SCAN_LIMIT + ' 个均被占用）')
        return
      }
      log('端口 ' + busyPort + ' 被其他程序占用，改用 ' + (busyPort + 1))
      listen(busyPort + 1, attempt + 1)
      return
    }
    fail('本地服务启动失败', err)
  })

  let attempt = 0
  let currentPort = startPort

  function listen(port, attemptIndex) {
    attempt = attemptIndex
    currentPort = port
    server.listen(port, HOST)
  }

  server.on('listening', () => {
    const port = server.address().port
    const url = 'http://' + HOST + ':' + port + '/'
    log('服务已启动：' + url)
    openBrowser(url)
    app.armNoClientExit()
  })

  listen(startPort, 0)
}

process.on('uncaughtException', (err) => {
  fail('未捕获异常', err)
})
process.on('unhandledRejection', (err) => {
  fail('未处理的 Promise 拒绝', err instanceof Error ? err : new Error(String(err)))
})

main()
