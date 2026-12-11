
import '../lib/setup.js';
import '../lib/container.js';
import { render } from 'ink';
import App from './App.js';
import { stopBot } from '../lib/bot.js';
import { InkPictureProvider } from 'ink-picture';

process.env.CAPYGG_TUI = '1';

const TUI_SIZE = {
    columns: 150,
    rows: 45
};

/**
 * Ink 8 adds incremental line rendering and synchronized terminal updates.
 * Keep this proxy for Windows launchers that expose stdin as a TTY but omit
 * stdout.isTTY; all writes still go to the original stdout stream.
 */
function getInkStdout(): NodeJS.WriteStream {
    if (process.stdout.isTTY) return process.stdout;

    if (!process.stdin.isTTY) {
        throw new Error(
            'CapyGG TUI requires an interactive terminal. Run it directly in Windows Terminal / PowerShell, not through a pipe or redirected output.'
        );
    }

    return new Proxy(process.stdout, {
        get(target, property) {
            if (property === 'isTTY') return true;

            const value = Reflect.get(target, property, target) as unknown;
            return typeof value === 'function' ? value.bind(target) : value;
        }
    }) as NodeJS.WriteStream;
}

const stdout = getInkStdout();

/**
 * Windows Terminal supports CSI 8;rows;columns t.
 * We only attempt resizing when running inside Windows Terminal
 * and the original terminal dimensions are available.
 */
const isWindowsTerminal =
    process.platform === 'win32' && Boolean(process.env.WT_SESSION);

const originalTerminalSize =
    isWindowsTerminal &&
    typeof stdout.columns === 'number' &&
    typeof stdout.rows === 'number'
        ? {
              columns: stdout.columns,
              rows: stdout.rows
          }
        : null;

let terminalSizeChanged = false;
let terminalSizeRestored = false;

function resizeTerminal(columns: number, rows: number): void {
    stdout.write(`\x1b[8;${rows};${columns}t`);
}

function restoreTerminalSize(): void {
    if (
        !terminalSizeChanged ||
        terminalSizeRestored ||
        !originalTerminalSize
    ) {
        return;
    }

    terminalSizeRestored = true;

    resizeTerminal(
        originalTerminalSize.columns,
        originalTerminalSize.rows
    );
}

// Resize before Ink initializes its layout.
if (
    originalTerminalSize &&
    (originalTerminalSize.columns !== TUI_SIZE.columns ||
        originalTerminalSize.rows !== TUI_SIZE.rows)
) {
    terminalSizeChanged = true;
    resizeTerminal(TUI_SIZE.columns, TUI_SIZE.rows);
}

/**
 * pollIntervalMs al máximo que permite setTimeout (~24 días) = sin polling.
 *
 * Por defecto ink-picture consulta la posición de cada imagen cada 16 ms con un setState que casi siempre
 * devuelve el mismo valor. React encola igual esos updates y solo los descarta cuando el componente se
 * vuelve a renderizar; como PixelAvatar está memoizado nunca se renderiza, y la cola crece sin límite
 * (~1,7 MB/min, ~2,4 GB por día). El avatar se re-renderiza solo cuando cambia su `layoutKey`.
 */
const instance = render(
    <InkPictureProvider config={{ cacheSize: 10, pollIntervalMs: 2_147_483_647 }}>
        <App />
    </InkPictureProvider>,
    {
        stdout,
        stdin: process.stdin,
        stderr: process.stderr,
        exitOnCtrlC: false,
        debug: false,
        patchConsole: false,
        interactive: true,
        alternateScreen: true,
        incrementalRendering: true,
        maxFps: 20
    }
);

let shuttingDown = false;

async function shutdown(): Promise<void> {
    if (shuttingDown) return;

    shuttingDown = true;

    try {
        await stopBot();
    } finally {
        instance.unmount();
        restoreTerminalSize();
    }
}

// Q / normal Ink exit: restore the original terminal dimensions.
void instance.waitUntilExit().then(() => {
    instance.unmount();
    restoreTerminalSize();
});

// Fallback for normal process termination.
process.once('exit', restoreTerminalSize);

process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
