const path = require('path');
const { spawn } = require('child_process');
const { resolvePythonExecutable } = require('./futureBudgetForecastService');

const refreshAiModel = () => {
    const pythonExecutable = resolvePythonExecutable();
    const scriptPath = path.resolve(__dirname, '..', '..', 'AI', 'refresh_model.py');

    return new Promise((resolve, reject) => {
        const child = spawn(pythonExecutable, [scriptPath], {
            cwd: path.resolve(__dirname, '..', '..'),
            stdio: ['ignore', 'pipe', 'pipe'],
            env: process.env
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
                reject(new Error(stderr.trim() || `AI refresh process exited with code ${code}`));
                return;
            }

            const text = stdout.trim();
            if (!text) {
                resolve({ message: 'Model refresh completed' });
                return;
            }

            try {
                resolve(JSON.parse(text));
            } catch (_error) {
                resolve({ message: 'Model refresh completed', output: text });
            }
        });
    });
};

module.exports = {
    refreshAiModel
};
