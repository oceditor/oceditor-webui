import { describe, expect, it } from 'vitest'
import {
  CLIENT_VERSION,
  RELEASE_LIST_URL,
  SCHEMA_CLIENT_VERSIONS,
  clientVersionForSchema,
  releaseTagUrl
} from './appVersion'

describe('客户端版本与对照表', () => {
  it('客户端版本来自构建注入而不是手写常量', () => {
    expect(CLIENT_VERSION).toBe('0.3.3')
  })

  it('数据格式版本能查到对应客户端版本，未知版本返回 null', () => {
    expect(clientVersionForSchema(3)).toBe('0.3.0')
    expect(clientVersionForSchema(8)).toBe('0.3.1')
    expect(clientVersionForSchema(9)).toBe('0.3.3')
    expect(clientVersionForSchema(99)).toBeNull()
    expect(clientVersionForSchema(null)).toBeNull()
    expect(SCHEMA_CLIENT_VERSIONS[5]).toBe('0.3.0')
  })

  it('Release 链接指向对应 tag，无合法版本时退回发行列表', () => {
    expect(releaseTagUrl('0.3.1')).toBe(`${RELEASE_LIST_URL}/tag/v0.3.1`)
    expect(releaseTagUrl('v0.3.3')).toBe(`${RELEASE_LIST_URL}/tag/v0.3.3`)
    expect(releaseTagUrl('开发中')).toBe(RELEASE_LIST_URL)
    expect(releaseTagUrl(undefined)).toBe(RELEASE_LIST_URL)
    expect(releaseTagUrl('')).toBe(RELEASE_LIST_URL)
  })
})
