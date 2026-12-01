import assert from 'node:assert/strict'
import { test } from 'node:test'
import { authErrorKey, safeNext } from './auth.ts'

test('next stays inside /tips', () => {
  for (const ok of ['/tips', '/tips/wwc2027', '/tips/wwc2027/predictions']) assert.equal(safeNext(ok), ok)
  for (const bad of [null, '', '/', '//evil.example', '/tips//../..', 'https://evil.example', '/tips\\evil', '/tipsy', '/tips?x=//evil', 'javascript:alert(1)', '/tips/../admin'])
    assert.equal(safeNext(bad), '/tips', String(bad))
})

test('a rejected profile reads as a taken name', () => {
  assert.equal(authErrorKey({ message: 'Database error saving new user', code: 'unexpected_failure' }), 'errNameTaken')
  assert.equal(authErrorKey({ message: 'x', code: 'invalid_credentials' }), 'errCredentials')
  assert.equal(authErrorKey({ message: 'x' }), 'errGeneric')
})
