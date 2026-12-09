import { join, dirname } from 'node:path'
import { homedir } from 'node:os'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { ConfigManager, CanvasClient, SecureStore, RosterStore, migrateZoomNameMap, registerContextTools, TemplateService, seedDefaultTemplates } from '@canvas-mcp/core'
import { registerReportingTools } from './tools/reporting.js'
import { registerContentTools } from './tools/content.js'
import { registerModuleTools } from './tools/modules.js'
import { registerResetTools } from './tools/reset.js'
import { registerFindTools } from './tools/find.js'
import { registerAttendanceTools } from './tools/attendance.js'

// Module-scope so cleanup is reachable from the top-level .catch()
let secureStore: SecureStore | undefined

function cleanup(exitCode = 0): never {
  secureStore?.destroy()
  process.exit(exitCode)
}

async function main() {
  secureStore = new SecureStore()

  const configFlagIndex = process.argv.indexOf('--config')
  const configPath = configFlagIndex !== -1 ? process.argv[configFlagIndex + 1] : undefined
  const configManager = new ConfigManager(configPath)
  const config = configManager.read()

  // 2.2 — Template Service initialization
  const defaultConfigDir = join(homedir(), '.config', 'mcp', 'canvas-mcp')
  const configDir = configPath != null ? dirname(configPath) : defaultConfigDir
  const templatesDir = join(configDir, 'templates')
  seedDefaultTemplates(templatesDir)
  const templateService = new TemplateService(templatesDir)

  // Create RosterStore and preload tokens.
  // Encryption-at-rest is currently disabled — FERPA protection relies on 0600 file perms.
  // The keyProvider wiring is retained in RosterStore's constructor for future re-enablement.
  const rosterStore = new RosterStore(configDir)
  try {
    const students = await rosterStore.load()
    secureStore.preload(students.map((s) => ({ canvasUserId: s.canvasUserId, name: s.name })))
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    process.stderr.write(`[roster] Failed to load roster at startup: ${msg}\n`)
  }

  // Migrate legacy zoom-name-map.json if present.
  // Adapter bridges RosterStore (returns null/boolean) to migration's local interface (undefined/void).
  migrateZoomNameMap(configDir, {
    findByCanvasUserId: async (id: number) => {
      const students = await rosterStore.load()
      const s = students.find((s) => s.canvasUserId === id)
      return s ?? undefined
    },
    appendZoomAlias: async (id: number, alias: string) => {
      await rosterStore.appendZoomAlias(id, alias)
    },
  }).catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err)
    process.stderr.write(`[roster] Migration failed: ${msg}\n`)
  })

  process.on('SIGINT', () => cleanup(0))
  process.on('SIGTERM', () => cleanup(0))
  process.on('SIGHUP', () => cleanup(0))
  process.on('uncaughtException', () => cleanup(1))

  const client = new CanvasClient(config.canvas)

  const { activeCourseId, courseCache } = config.program

  let instructions: string
  if (activeCourseId !== null) {
    const cached = courseCache[String(activeCourseId)]
    const label = cached
      ? `${cached.name} (${cached.code})${cached.term ? `, ${cached.term}` : ''}`
      : `Canvas ID ${activeCourseId}`
    instructions = [
      `Active course: ${label}, Canvas ID: ${activeCourseId}.`,
      `Do NOT call get_active_course — the active course is already known from the information above.`,
      `Do NOT call set_active_course unless the user explicitly asks to switch to a different course.`,
      `All course-specific tools default to this course when no course_id argument is provided.`,
      `IMPORTANT — student privacy blinding: get_grades and get_submission_status return student names as [STUDENT_NNN] tokens instead of real names (FERPA compliance).`,
      `This is intentional. Do NOT call these tools again trying to obtain real names.`,
      `When answering questions about students, reference them by their [STUDENT_NNN] token and include the relevant numeric data (scores, counts).`,
      `The user sees the same tokens. If they need to know who a token refers to, they can look it up with student_pii(action='resolve').`,
    ].join(' ')
  } else {
    instructions = `No active course is set. Call set_active_course before using any course-specific tools.`
  }

  const server = new McpServer({ name: 'canvas-mcp', version: '0.1.0' }, { instructions })
  registerContextTools(server, client, configManager, rosterStore, secureStore)
  registerReportingTools(server, client, configManager, secureStore)
  registerContentTools(server, client, configManager)
  registerModuleTools(server, client, configManager, templateService)
  registerResetTools(server, client, configManager)
  registerFindTools(server, client, configManager, templateService)
  registerAttendanceTools(server, client, configManager, secureStore, rosterStore)
  await server.connect(new StdioServerTransport())
}

main().catch((err) => {
  process.stderr.write(`Fatal: ${(err as Error).message}\n`)
  cleanup(1)
})
