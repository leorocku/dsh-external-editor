import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-session-query'
import type {} from '@deepseek-ai/dsh-session-title'
import type {} from '@deepseek-ai/dsh-working-directory'
import z from '@deepseek-ai/schemastery'
import { createEditor, preflight, editorRoute, type EditorConfig } from './editor.js'

export const name = 'dsh-external-editor'
export const inject = ['connection', 'webServer', 'sessionQuery', 'workingDirectory']
export const Config = z.object({
  executable: z.string().description('已验证的 cudatext.exe 绝对路径；默认使用 Program Files 下的 cudatext/cudatext.exe。'),
})
export function apply(ctx: Context, config: EditorConfig) {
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
    check: cwd => preflight(config, cwd),
  })
  ctx.connection.fetch.register({ path: '/api/external-editor', methods: ['POST'], requestBody: 'buffered',
    fetch: request => editorRoute(request, ctx.webServer.getOrigin(), ctx.connection.allowsRemoteAuthorities, dispatch),
  })
}
