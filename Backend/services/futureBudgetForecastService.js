const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const resolvePythonExecutable = () => {
    const configured = process.env.FUTURE_BUDGET_PYTHON || process.env.PYTHON_EXECUTABLE || process.env.PYTHON;
    if (configured && String(configured).trim()) {
        return String(configured).trim();
    }

    const localVenvPython = path.resolve(__dirname, '..', '..', '.venv', 'Scripts', 'python.exe');
    if (fs.existsSync(localVenvPython)) {
        return localVenvPython;
    }

    return process.platform === 'win32' ? 'python' : 'python3';
};

const runPythonForecast = (payload) => {
    const pythonExecutable = resolvePythonExecutable();
    const scriptPath = path.resolve(__dirname, '..', '..', 'AI', 'predict_future_budget.py');

    return new Promise((resolve, reject) => {
        const child = spawn(pythonExecutable, [scriptPath], {
            cwd: path.resolve(__dirname, '..', '..'),
            stdio: ['pipe', 'pipe', 'pipe']
        });

        let stdout = '';
        let stderr = '';

        child.stdout.on('data', (chunk) => {
            stdout += chunk.toString('utf8');
        });

        child.stderr.on('data', (chunk) => {
            stderr += chunk.toString('utf8');
        });

        child.on('error', reject);
        child.on('close', (code) => {
            if (code !== 0) {
                const errorMessage = stderr.trim() || `AI forecast process exited with code ${code}`;
                console.error('[AI Forecast] Python error:\n', errorMessage);
                reject(new Error(errorMessage));
                return;
            }

            try {
                resolve(JSON.parse(stdout || '{}'));
            } catch (error) {
                reject(new Error(`Failed to parse AI forecast response: ${error.message}`));
            }
        });

        // Suppress stdin pipe errors (EPIPE/EOF) — these happen when Python crashes
        // before reading stdin. The real error is captured via stderr in the close handler.
        child.stdin.on('error', () => {});
        child.stdin.end(JSON.stringify(payload));
    });
};

const forecastFutureBudgetDemand = async ({ items, usageLogs, horizonMonths = 2 }) => {
    const payload = {
        horizon_months: horizonMonths,
        items,
        usage_logs: usageLogs
    };

    const response = await runPythonForecast(payload);
    return Array.isArray(response?.predictions) ? response.predictions : [];
};

module.exports = {
    forecastFutureBudgetDemand,
    resolvePythonExecutable
};