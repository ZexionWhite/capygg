import assert from 'node:assert/strict';
import test from 'node:test';
import { chatCompletion, formatProviderError, LlmError } from './client.js';

test('formats structured provider errors without truncating the useful fields', () => {
	const body = JSON.stringify({
		type: 'about:blank',
		title: 'Bad Gateway',
		status: 502,
		detail: 'The inference backend is temporarily unavailable.',
		extra: 'ignored'
	});

	assert.equal(
		formatProviderError(502, body, 'req-123'),
		'HTTP 502: {"type":"about:blank","title":"Bad Gateway","status":502,"detail":"The inference backend is temporarily unavailable."} (request id: req-123)'
	);
});

test('redacts provider account and function identifiers from error details', () => {
	const body = JSON.stringify({
		title: 'Not Found',
		detail: "Function id 'private-function-id' version 'null' is not found in account 'private-account-id'."
	});

	const message = formatProviderError(404, body);
	assert.match(message, /Function id '\[redacted\]'/);
	assert.match(message, /account '\[redacted\]'/);
	assert.doesNotMatch(message, /private-function-id|private-account-id/);
});

test('simulates an AI request and preserves the upstream 502 details and request id', async () => {
	const originalFetch = globalThis.fetch;
	const originalApiKey = process.env.NVIDIA_API_KEY;
	const originalBaseUrl = process.env.LLM_BASE_URL;
	let capturedUrl = '';
	let capturedBody = '';
	const mockedFetch: typeof fetch = async (input, init) => {
		capturedUrl = String(input);
		capturedBody = typeof init?.body === 'string' ? init.body : '';
		return new Response(
			JSON.stringify({
				type: 'about:blank',
				title: 'Bad Gateway',
				status: 502,
				detail: 'The inference backend is temporarily unavailable.'
			}),
			{ status: 502, headers: { 'content-type': 'application/problem+json', 'x-request-id': 'req-simulated' } }
		);
	};

	process.env.NVIDIA_API_KEY = 'test-key-not-sent-to-network';
	process.env.LLM_BASE_URL = 'https://llm.test/v1';
	globalThis.fetch = mockedFetch;

	try {
		await assert.rejects(
			chatCompletion({ messages: [{ role: 'user', content: 'Respondé solamente: prueba de diagnóstico.' }] }),
			(error: unknown) => {
				assert.ok(error instanceof LlmError);
				assert.equal(error.status, 502);
				assert.match(error.message, /inference backend is temporarily unavailable/);
				assert.match(error.message, /req-simulated/);
				return true;
			}
		);
		assert.equal(capturedUrl, 'https://llm.test/v1/chat/completions');
		assert.match(capturedBody, /prueba de diagnóstico/);
	} finally {
		globalThis.fetch = originalFetch;
		if (originalApiKey === undefined) delete process.env.NVIDIA_API_KEY;
		else process.env.NVIDIA_API_KEY = originalApiKey;
		if (originalBaseUrl === undefined) delete process.env.LLM_BASE_URL;
		else process.env.LLM_BASE_URL = originalBaseUrl;
	}
});
