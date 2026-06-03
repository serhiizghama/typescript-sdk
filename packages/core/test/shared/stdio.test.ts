import { ReadBuffer } from '../../src/shared/stdio.js';
import type { JSONRPCMessage } from '../../src/types/index.js';

const testMessage: JSONRPCMessage = {
    jsonrpc: '2.0',
    method: 'foobar'
};

test('should have no messages after initialization', () => {
    const readBuffer = new ReadBuffer();
    expect(readBuffer.readMessage()).toBeNull();
});

test('should only yield a message after a newline', () => {
    const readBuffer = new ReadBuffer();

    readBuffer.append(Buffer.from(JSON.stringify(testMessage)));
    expect(readBuffer.readMessage()).toBeNull();

    readBuffer.append(Buffer.from('\n'));
    expect(readBuffer.readMessage()).toEqual(testMessage);
    expect(readBuffer.readMessage()).toBeNull();
});

test('should be reusable after clearing', () => {
    const readBuffer = new ReadBuffer();

    readBuffer.append(Buffer.from('foobar'));
    readBuffer.clear();
    expect(readBuffer.readMessage()).toBeNull();

    readBuffer.append(Buffer.from(JSON.stringify(testMessage)));
    readBuffer.append(Buffer.from('\n'));
    expect(readBuffer.readMessage()).toEqual(testMessage);
});

describe('non-JSON line filtering', () => {
    test('should skip empty lines', () => {
        const readBuffer = new ReadBuffer();
        readBuffer.append(Buffer.from('\n\n' + JSON.stringify(testMessage) + '\n\n'));

        expect(readBuffer.readMessage()).toEqual(testMessage);
        expect(readBuffer.readMessage()).toBeNull();
    });

    test('should skip non-JSON lines before a valid message', () => {
        const readBuffer = new ReadBuffer();
        readBuffer.append(Buffer.from('Debug: Starting server\n' + 'Warning: Something happened\n' + JSON.stringify(testMessage) + '\n'));

        expect(readBuffer.readMessage()).toEqual(testMessage);
        expect(readBuffer.readMessage()).toBeNull();
    });

    test('should skip non-JSON lines interleaved with multiple valid messages', () => {
        const readBuffer = new ReadBuffer();
        const message1: JSONRPCMessage = { jsonrpc: '2.0', method: 'method1' };
        const message2: JSONRPCMessage = { jsonrpc: '2.0', method: 'method2' };

        readBuffer.append(
            Buffer.from(
                'Debug line 1\n' +
                    JSON.stringify(message1) +
                    '\n' +
                    'Debug line 2\n' +
                    'Another non-JSON line\n' +
                    JSON.stringify(message2) +
                    '\n'
            )
        );

        expect(readBuffer.readMessage()).toEqual(message1);
        expect(readBuffer.readMessage()).toEqual(message2);
        expect(readBuffer.readMessage()).toBeNull();
    });

    test('should preserve incomplete JSON at end of buffer until completed', () => {
        const readBuffer = new ReadBuffer();
        readBuffer.append(Buffer.from('{"jsonrpc": "2.0", "method": "test"'));
        expect(readBuffer.readMessage()).toBeNull();

        readBuffer.append(Buffer.from('}\n'));
        expect(readBuffer.readMessage()).toEqual({ jsonrpc: '2.0', method: 'test' });
    });

    test('should skip lines with unbalanced braces', () => {
        const readBuffer = new ReadBuffer();
        readBuffer.append(Buffer.from('{incomplete\n' + 'incomplete}\n' + JSON.stringify(testMessage) + '\n'));

        expect(readBuffer.readMessage()).toEqual(testMessage);
        expect(readBuffer.readMessage()).toBeNull();
    });

    test('should skip lines that look like JSON but fail to parse', () => {
        const readBuffer = new ReadBuffer();
        readBuffer.append(Buffer.from('{invalidJson: true}\n' + JSON.stringify(testMessage) + '\n'));

        expect(readBuffer.readMessage()).toEqual(testMessage);
        expect(readBuffer.readMessage()).toBeNull();
    });

    test('should tolerate leading/trailing whitespace around valid JSON', () => {
        const readBuffer = new ReadBuffer();
        const message: JSONRPCMessage = { jsonrpc: '2.0', method: 'test' };
        readBuffer.append(Buffer.from('  ' + JSON.stringify(message) + '  \n'));

        expect(readBuffer.readMessage()).toEqual(message);
    });

    test('should still throw on valid JSON that fails schema validation', () => {
        const readBuffer = new ReadBuffer();
        readBuffer.append(Buffer.from('{"not": "a jsonrpc message"}\n'));

        expect(() => readBuffer.readMessage()).toThrow();
    });

    test('should attach recoveredId to error when JSON-RPC frame has a recoverable string id', () => {
        const readBuffer = new ReadBuffer();
        // Valid JSON but missing jsonrpc field; id is recoverable
        readBuffer.append(Buffer.from('{"id":"req-1","method":"tools/list","params":{}}\n'));

        let thrownError: unknown;
        try {
            readBuffer.readMessage();
        } catch (e) {
            thrownError = e;
        }

        expect(thrownError).toBeDefined();
        expect((thrownError as { recoveredId?: unknown }).recoveredId).toBe('req-1');
    });

    test('should attach recoveredId to error when JSON-RPC frame has a recoverable numeric id', () => {
        const readBuffer = new ReadBuffer();
        readBuffer.append(Buffer.from('{"id":42,"method":"tools/list","params":{}}\n'));

        let thrownError: unknown;
        try {
            readBuffer.readMessage();
        } catch (e) {
            thrownError = e;
        }

        expect(thrownError).toBeDefined();
        expect((thrownError as { recoveredId?: unknown }).recoveredId).toBe(42);
    });

    test('should not attach recoveredId when the frame has no id field', () => {
        const readBuffer = new ReadBuffer();
        // Notification-like frame missing jsonrpc; no id
        readBuffer.append(Buffer.from('{"method":"notifications/initialized","params":{}}\n'));

        let thrownError: unknown;
        try {
            readBuffer.readMessage();
        } catch (e) {
            thrownError = e;
        }

        expect(thrownError).toBeDefined();
        expect((thrownError as { recoveredId?: unknown }).recoveredId).toBeUndefined();
    });

    test('should not attach recoveredId for batch (array) frames', () => {
        const readBuffer = new ReadBuffer();
        readBuffer.append(Buffer.from('[{"jsonrpc":"2.0","id":1,"method":"ping"},{"jsonrpc":"2.0","id":2,"method":"ping"}]\n'));

        let thrownError: unknown;
        try {
            readBuffer.readMessage();
        } catch (e) {
            thrownError = e;
        }

        expect(thrownError).toBeDefined();
        expect((thrownError as { recoveredId?: unknown }).recoveredId).toBeUndefined();
    });
});
