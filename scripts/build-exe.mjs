#!/usr/bin/env node
/**
 * 构建一键启动的 Thinking.exe（Windows 单文件可执行程序）
 *
 * 流程：
 *   1. npm run build 生成 dist/
 *   2. 把 dist/ 打包成 app.zip
 *   3. 用 esbuild 把启动器打成 CommonJS 单文件
 *   4. 用 Node SEA（单可执行应用）+ postject 注入，产出独立 exe（内嵌运行所需全部资源）
 *   5. 把 PE 子系统改为 GUI，双击启动时不弹出黑色控制台窗口
 *   6. 输出到项目根目录 Thinking.exe
 *
 * 用法：npm run build:exe
 */

import { execFileSync, execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { zipSync } from 'fflate'
import { build as esbuild } from 'esbuild'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
process.chdir(root)

const OUT_EXE = path.join(root, 'Thinking.exe')
const WORK_DIR = path.join(root, '_build', 'exe')
const SEA_FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'

function step(message) {
  console.log('\n[build:exe] ' + message)
}

function collectFiles(dir, prefix = '', out = {}) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    const rel = prefix ? prefix + '/' + entry.name : entry.name
    if (entry.isDirectory()) collectFiles(full, rel, out)
    else if (entry.isFile()) out[rel] = new Uint8Array(fs.readFileSync(full))
  }
  return out
}

/** 将 PE 可选头中的 Subsystem 字段改为 WINDOWS_GUI(2)，双击不再弹出控制台窗口 */
function patchGuiSubsystem(exePath) {
  const fd = fs.openSync(exePath, 'r+')
  try {
    const dosHeader = Buffer.alloc(64)
    fs.readSync(fd, dosHeader, 0, 64, 0)
    if (dosHeader.toString('ascii', 0, 2) !== 'MZ') throw new Error('不是有效的 PE 文件')
    const peOffset = dosHeader.readUInt32LE(0x3c)
    const peHeader = Buffer.alloc(24)
    fs.readSync(fd, peHeader, 0, 24, peOffset)
    if (peHeader.toString('ascii', 0, 4) !== 'PE\0\0') throw new Error('缺少 PE 签名')

    // COFF 头 20 字节，其后是可选头；Subsystem 在可选头偏移 68（PE32 / PE32+ 相同）
    const optionalStart = peOffset + 24
    const optional = Buffer.alloc(72)
    fs.readSync(fd, optional, 0, 72, optionalStart)
    const magic = optional.readUInt16LE(0)
    if (magic !== 0x10b && magic !== 0x20b) throw new Error('未知的 PE 可选头类型: ' + magic)
    const previous = optional.readUInt16LE(68)
    if (previous !== 2) {
      optional.writeUInt16LE(2, 68)
      fs.writeSync(fd, optional, 0, 72, optionalStart)
    }
    return previous
  } finally {
    fs.closeSync(fd)
  }
}

function run(command, args) {
  execFileSync(command, args, { cwd: root, stdio: 'inherit' })
}

async function main() {
  if (process.platform !== 'win32') {
    throw new Error('Thinking.exe 仅支持在 Windows 上构建')
  }

  fs.rmSync(WORK_DIR, { recursive: true, force: true })
  fs.mkdirSync(WORK_DIR, { recursive: true })

  try {
    step('1/6 构建生产版本（tsc + vite build）')
    execSync('npm run build', { cwd: root, stdio: 'inherit' })
    const distDir = path.join(root, 'dist')
    if (!fs.existsSync(path.join(distDir, 'index.html'))) throw new Error('dist/index.html 不存在')

    step('2/6 压缩应用资源为 app.zip')
    const zipped = zipSync(collectFiles(distDir), { level: 9 })
    const zipPath = path.join(WORK_DIR, 'app.zip')
    fs.writeFileSync(zipPath, zipped)
    console.log('   app.zip ' + (zipped.length / 1024).toFixed(1) + ' KB')

    step('3/6 打包启动器脚本')
    const launcherPath = path.join(WORK_DIR, 'launcher.cjs')
    await esbuild({
      entryPoints: [path.join(root, 'scripts', 'exe-launcher.cjs')],
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node22',
      outfile: launcherPath,
      legalComments: 'none',
      logLevel: 'warning'
    })
    console.log('   launcher.cjs ' + (fs.statSync(launcherPath).size / 1024).toFixed(1) + ' KB')

    step('4/6 生成 SEA blob')
    const blobPath = path.join(WORK_DIR, 'sea-prep.blob')
    const configPath = path.join(WORK_DIR, 'sea-config.json')
    fs.writeFileSync(
      configPath,
      JSON.stringify(
        {
          main: launcherPath,
          output: blobPath,
          disableExperimentalSEAWarning: true,
          useSnapshot: false,
          useCodeCache: false,
          assets: {
            'app.zip': zipPath
          }
        },
        null,
        2
      )
    )
    run(process.execPath, ['--experimental-sea-config', configPath])
    console.log('   sea-prep.blob ' + (fs.statSync(blobPath).size / 1024).toFixed(1) + ' KB')

    step('5/6 复制 Node 运行时并注入资源')
    const builtExe = path.join(WORK_DIR, 'Thinking.exe')
    fs.copyFileSync(process.execPath, builtExe)
    const postjectCli = path.join(root, 'node_modules', 'postject', 'dist', 'cli.js')
    if (!fs.existsSync(postjectCli)) throw new Error('缺少 postject，请先执行 npm install')
    run(process.execPath, [postjectCli, builtExe, 'NODE_SEA_BLOB', blobPath, '--sentinel-fuse', SEA_FUSE])
    console.log('   注入完成')

    step('6/6 隐藏控制台窗口并写入项目根目录')
    const previousSubsystem = patchGuiSubsystem(builtExe)
    console.log('   PE Subsystem: ' + previousSubsystem + ' -> 2 (GUI)')
    try {
      fs.copyFileSync(builtExe, OUT_EXE)
    } catch (err) {
      if (err && (err.code === 'EBUSY' || err.code === 'EPERM' || err.code === 'EACCES')) {
        throw new Error('无法写入 Thinking.exe，请先退出正在运行的 Thinking.exe 后重试')
      }
      throw err
    }
    console.log('   已生成 ' + OUT_EXE + '（' + (fs.statSync(OUT_EXE).size / 1048576).toFixed(1) + ' MB）')
    console.log('\n[build:exe] 完成，双击 Thinking.exe 即可启动。')
  } finally {
    try {
      fs.rmSync(WORK_DIR, { recursive: true, force: true })
    } catch {
      // 临时目录偶尔被占用，忽略即可
    }
  }
}

main().catch((err) => {
  console.error('\n[build:exe] 构建失败：' + (err && err.stack ? err.stack : err))
  process.exit(1)
})
