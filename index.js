import z from '@deepseek-ai/schemastery'
import { createEditor, launchEditor, editorRoute } from './editor.js'

export const name = 'dsh-external-editor'
export const inject = ['connection', 'webServer', 'sessionQuery', 'workingDirectory', 'sessionTitle']
export const Config = z.object({
  executable: z.string().description('编辑器 .exe 的绝对路径；默认使用用户目录下的 Programs/cudatext/cudatext.exe。'),
})
export function apply(ctx, config) {
  const dispatch = createEditor({
    workspace: id => ctx.sessionQuery.inspectSession(id, session => ({ cwd: ctx.workingDirectory.get(session), title: ctx.sessionTitle.get(session)?.title })),
    launch: (cwd, draft, result) => launchEditor(config, cwd, draft, result),
  })
  ctx.connection.fetch.register({ path: '/api/external-editor', methods: ['POST'], requestBody: 'buffered',
    fetch: request => editorRoute(request, ctx.webServer.getOrigin(), ctx.connection.allowsRemoteAuthorities, dispatch),
  })
}
