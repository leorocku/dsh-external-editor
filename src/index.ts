import type { Context, Volatile } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-session-query'
import type {} from '@deepseek-ai/dsh-session-title'
import type {} from '@deepseek-ai/dsh-working-directory'
import z from '@deepseek-ai/schemastery'
import { createEditor, editorRoute } from './editor.js'
import { createCudaTextAdapter, createSublimeAdapter, EditorError, type EditorAdapter } from './editors.js'

export const name = 'dsh-external-editor'
export const inject = ['connection', 'webServer', 'sessionQuery', 'workingDirectory']

export interface EditorConfig {
  editor: Volatile<string>
  cudatextExecutable: Volatile<string | undefined>
  sublimeExecutable: Volatile<string | undefined>
}

export const Config = z.object({
  editor: z.string().default('cudatext').description('默认外部编辑器：cudatext 或 sublime。').volatile(),
  cudatextExecutable: z.string().description('CudaText 的 cudatext.exe 绝对路径；留空时自动查找。').volatile(),
  sublimeExecutable: z.string().description('Sublime Text 的 sublime_text.exe 绝对路径；留空时自动查找。').volatile(),
})

export function apply(ctx: Context, config: EditorConfig) {
  const editors = new Map<string, EditorAdapter>([
    ['cudatext', createCudaTextAdapter(() => config.cudatextExecutable.get())],
    ['sublime', createSublimeAdapter(() => config.sublimeExecutable.get())],
  ])
  const selectEditor = (): EditorAdapter => {
    const id = config.editor.get() || 'cudatext'
    const adapter = editors.get(id)
    if (!adapter) throw new EditorError(`不支持的外部编辑器：${id}。`)
    return adapter
  }
  const dispatch = createEditor({
    workspace: async id => {
      const observation = await ctx.sessionQuery.observeSession(id)
      try {
        const values = observation.projections?.values
        return {
          cwd: values?.workingDirectory ?? ctx.workingDirectory.defaultDirectory,
          title: values?.title ?? undefined,
        }
      } finally {
        observation[Symbol.dispose]()
      }
    },
    editor: selectEditor,
  })
  ctx.connection.fetch.register({ path: '/api/external-editor', methods: ['POST'], requestBody: 'buffered',
    fetch: request => editorRoute(request, ctx.webServer.getOrigin(), ctx.connection.allowsRemoteAuthorities, dispatch),
  })
}
