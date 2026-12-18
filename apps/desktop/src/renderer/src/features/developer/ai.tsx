/**
 * AI assistance. What comes back is always a draft the user takes over or throws away:
 * nothing it writes is sent or run by itself.
 */
import type { HttpResponse } from '@flitzer/contracts'
import { redactHeaders, redactJson, redactRequest } from '@flitzer/runner'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { openDialog } from '@/store/dialogs'
import { useExecutionStore } from '@/store/execution'
import { data, loadLibrary, unwrap } from '@/store/library'
import { createDraft, emptyDefinition, useWorkspaceStore } from '@/store/workspace'
import { AiSettings, Assistant, Draft } from './AiDialogs'

export const showAiSettings = () =>
  openDialog((close) => (
    <Modal title="AI settings" onClose={close}>
      <AiSettings done={() => {}} />
    </Modal>
  ))

export const draftRequestWithAi = () =>
  openDialog((close) => (
    <Assistant
      title="Draft a request with AI"
      prompt="Describe the request"
      required
      close={close}
      request={(instruction) => ({ task: 'request', instruction })}
    >
      {(answer) =>
        answer.task === 'request' && (
          <>
            <Draft
              label="Drafted request"
              text={[
                `${answer.method} ${answer.url}`,
                ...answer.headers.map((h) => `${h.name}: ${h.value}`),
                answer.body,
              ]
                .filter(Boolean)
                .join('\n')}
            />
            <p className="text-xs text-muted">{answer.notes}</p>
            <Button
              variant="primary"
              onClick={() => {
                const definition = emptyDefinition()
                useWorkspaceStore.getState().openDraft(
                  createDraft({
                    ...definition,
                    method: answer.method,
                    url: answer.url,
                    headers: answer.headers.map((h) => ({
                      id: crypto.randomUUID(),
                      enabled: true,
                      key: h.name,
                      value: h.value,
                    })),
                    body: answer.body
                      ? { ...definition.body, type: 'json', text: answer.body }
                      : definition.body,
                  }),
                )
                close()
              }}
            >
              Open as a new request
            </Button>
          </>
        )
      }
    </Assistant>
  ))

const BODY_LIMIT = 20_000

/** What a test writer needs, with credentials taken out before it even reaches the preview. */
function describe(response: HttpResponse, method: string) {
  const request = redactRequest({
    method,
    url: response.url,
    headers: response.requestHeaders,
    body: null,
  })
  return {
    request: [
      `${method} ${request.url}`,
      ...request.headers.map(([name, value]) => `${name}: ${value}`),
    ].join('\n'),
    response: [
      `${response.status} ${response.statusText}`,
      ...redactHeaders(response.headers).map(([name, value]) => `${name}: ${value}`),
      '',
      response.body.encoding === 'base64'
        ? '(binary body)'
        : redactJson(response.body.preview).slice(0, BODY_LIMIT),
    ].join('\n'),
  }
}

export function writeTestsWithAi(tabId: string) {
  const draft = () => useWorkspaceStore.getState().tabs.find((tab) => tab.id === tabId)
  const execution = useExecutionStore.getState().byTab[tabId]
  const result = execution?.status === 'done' ? execution.result : undefined
  const response = result?.status === 'completed' ? result.response : undefined
  openDialog((close) =>
    !response ? (
      <Modal title="Write tests with AI" onClose={close}>
        <p className="text-xs text-muted">
          Send the request first: tests are written for its answer.
        </p>
      </Modal>
    ) : (
      <Assistant
        title="Write tests with AI"
        prompt="What should be checked (optional)"
        close={close}
        request={(instruction) => ({
          task: 'tests',
          instruction,
          ...describe(response, draft()!.method),
        })}
      >
        {(answer) =>
          answer.task === 'tests' && (
            <>
              <Draft label="Drafted tests" text={answer.script} />
              <p className="text-xs text-muted">
                {answer.notes} Read the script before you add it.
              </p>
              <Button
                variant="primary"
                onClick={() => {
                  const current = draft()
                  if (current) {
                    const before = current.scripts.postResponse.trimEnd()
                    useWorkspaceStore.getState().updateTab(tabId, {
                      scripts: {
                        ...current.scripts,
                        postResponse: `${before ? `${before}\n\n` : ''}${answer.script}\n`,
                      },
                    })
                  }
                  close()
                }}
              >
                Add to the post-response script
              </Button>
            </>
          )
        }
      </Assistant>
    ),
  )
}

export const documentWithAi = (collectionId: string, name: string) =>
  openDialog((close) => (
    <Assistant
      title={`Draft documentation for ${name} with AI`}
      prompt="Anything to emphasise (optional)"
      close={close}
      request={(instruction) => ({ task: 'docs', instruction, collectionId })}
    >
      {(answer) =>
        answer.task === 'docs' && (
          <>
            <Draft label="Drafted documentation" text={answer.markdown} />
            <Button
              variant="primary"
              onClick={() =>
                window.confirm(`Replace the description of ${name} with this draft?`) &&
                void (async () => {
                  await unwrap(
                    data().saveDescription({ id: collectionId, description: answer.markdown }),
                  )
                  await loadLibrary()
                  close()
                })()
              }
            >
              Use as the collection description
            </Button>
          </>
        )
      }
    </Assistant>
  ))
