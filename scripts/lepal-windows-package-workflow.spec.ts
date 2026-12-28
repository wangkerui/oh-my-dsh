import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import yaml from 'js-yaml'
import { expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '..')
const workflow = yaml.load(readFileSync(resolve(root, '.github/workflows/lepal-windows-package.yml'), 'utf8')) as {
  on: { workflow_dispatch: { inputs: Record<string, { type?: string; required?: boolean; default?: string }> } }
  jobs: { package: { steps: Array<{ name?: string; env?: Record<string, string>; run?: string }> } }
}

it('dispatches the LePal portal and optional update release ID inputs', () => {
  const inputs = workflow.on.workflow_dispatch.inputs
  expect(inputs.lepal_portal_url).toMatchObject({ type: 'string', required: true })
  expect(inputs.lepal_update_release_id).toMatchObject({ type: 'string', required: false, default: '' })
  const configure = workflow.jobs.package.steps.find(step => step.name === 'Configure LePal package settings')!
  expect(configure.env).toMatchObject({
    LEPAL_PORTAL_URL: '${{ inputs.lepal_portal_url }}',
    LEPAL_UPDATE_RELEASE_ID: '${{ inputs.lepal_update_release_id || secrets.LEPAL_UPDATE_RELEASE_ID }}',
  })
  expect(configure.run).toContain('lepal_update_release_id must contain 32 lowercase hexadecimal characters')
  expect(configure.run).toContain('DOWNLOAD_TEST_RELEASE_ID=${releaseId}')
})
