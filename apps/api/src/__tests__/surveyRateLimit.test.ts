import http from 'node:http'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resetSurveySubmissionLimiter, surveysDb } from '../routes/surveys.js'
import { buildDefaultRouter, createServerApp } from '../server.js'

const activeServers: http.Server[] = []

function listenOnEphemeralPort(server: http.Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      if (!addr || typeof addr === 'string') {
        reject(new Error('Failed to bind ephemeral port'))
        return
      }
      resolve(addr.port)
    })
  })
}

async function startTestApp(): Promise<string> {
  const server = http.createServer(createServerApp(buildDefaultRouter()))
  activeServers.push(server)
  const port = await listenOnEphemeralPort(server)
  return `http://127.0.0.1:${port}`
}

const validBody = {
  email: 'intake@district.edu',
  first_name: 'Elena',
  last_name: 'Rostova',
  organization: 'West District',
  job_role: 'Curriculum Director',
  audience_tag: 'district_admins',
  consent_outreach: true,
}

function submit(baseUrl: string, body: Record<string, unknown>, forwardedFor?: string) {
  return fetch(`${baseUrl}/api/surveys`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(forwardedFor ? { 'x-forwarded-for': forwardedFor } : {}),
    },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  surveysDb.length = 0
  resetSurveySubmissionLimiter()
})

afterEach(async () => {
  await Promise.all(
    activeServers.splice(0).map(
      (server) => new Promise<void>((resolve) => server.close(() => resolve())),
    ),
  )
})

describe('public survey intake', () => {
  it('lets a normal submission through', async () => {
    const baseUrl = await startTestApp()
    const response = await submit(baseUrl, validBody)
    expect(response.status).toBe(201)
    expect(surveysDb).toHaveLength(1)
  })

  it('answers 429 after too many submissions from one address', async () => {
    const baseUrl = await startTestApp()
    const statuses: number[] = []
    for (let i = 0; i < 6; i += 1) {
      statuses.push((await submit(baseUrl, validBody, '203.0.113.9')).status)
    }
    expect(statuses.slice(0, 5)).toEqual([201, 201, 201, 201, 201])
    const blocked = statuses[5]
    expect(blocked).toBe(429)

    const response = await submit(baseUrl, validBody, '203.0.113.9')
    expect(response.status).toBe(429)
    const body = (await response.json()) as { retry_after_seconds: number }
    expect(body.retry_after_seconds).toBeGreaterThan(0)
    expect(surveysDb).toHaveLength(5)
  })

  it('counts each address on its own', async () => {
    const baseUrl = await startTestApp()
    for (let i = 0; i < 5; i += 1) await submit(baseUrl, validBody, '203.0.113.9')
    const other = await submit(baseUrl, validBody, '198.51.100.4')
    expect(other.status).toBe(201)
  })

  it('drops a submission that fills the honeypot, without storing it', async () => {
    const baseUrl = await startTestApp()
    const response = await submit(baseUrl, { ...validBody, website: 'https://spam.example' })
    expect(response.status).toBe(202)
    expect(surveysDb).toHaveLength(0)
  })
})
