import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-session-query'
import type {} from '@deepseek-ai/dsh-session-title'
import type {} from '@deepseek-ai/dsh-working-directory'
import z from '@deepseek-ai/schemastery'
import { createEditor, launchEditor, editorRoute, type EditorConfig } from './editor.js'

export const name = 'dsh-external-editor'
export const inject = ['connection', 'webServer', 'sessionQuery', 'workingDirectory', 'sessionTitle']
export const Config = z.object({
  executable: z.string().description('编辑器 .exe 的绝对路径；默认使用用户目录下的 Programs/cudatext/cudatext.exe。'),
})
export function apply(ctx: Context, config: EditorConfig) {
  const dispatch = createEditor({
    workspace: id => ctx.sessionQuery.inspectSession(id, session => ({ cwd: ctx.workingDirectory.get(session), title: ctx.sessionTitle.get(session)?.title })),
    launch: (cwd, draft) => launchEditor(config, cwd, draft),
  })
  ctx.connection.fetch.register({ path: '/api/external-editor', methods: ['POST'], requestBody: 'buffered',
    fetch: request => editorRoute(request, ctx.webServer.getOrigin(), ctx.connection.allowsRemoteAuthorities, dispatch),
  })
}
