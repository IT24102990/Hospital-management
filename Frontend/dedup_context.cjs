const fs = require('fs');
const path = 'C:/Users/U S E R/Desktop/AI Proj/test/Frontend/src/context/PreferencesContext.jsx';
let content = fs.readFileSync(path, 'utf8');

function deduplicateObject(str) {
    // Find the content inside the outer braces
    const startBracket = str.indexOf('{');
    const endBracket = str.lastIndexOf('}');
    if (startBracket === -1 || endBracket === -1) return str;

    const prefix = str.substring(0, startBracket + 1);
    const suffix = str.substring(endBracket);
    const body = str.substring(startBracket + 1, endBracket);

    const lines = body.split('\n');
    const keyMap = new Map();
    const resultLines = [];

    lines.forEach((line, index) => {
        const trimmed = line.trim();
        // Match key: 'value' or key: value
        const match = trimmed.match(/^([a-zA-Z0-9_]+)\s*:/);
        if (match) {
            const key = match[1];
            keyMap.set(key, line);
        } else {
            // Keep comments, spread operators, etc. in order
            resultLines.push({ type: 'other', content: line, index });
        }
    });

    // We want to preserve order but only keep the LAST occurrence of each key.
    // Actually, preserving order of the LAST occurrence is usually best.
    const keysHandled = new Set();
    const finalLines = [];

    // Re-process lines to keep only the last version of each key
    for (let i = lines.length - 1; i >= 0; i--) {
        const trimmed = lines[i].trim();
        const match = trimmed.match(/^([a-zA-Z0-9_]+)\s*:/);
        if (match) {
            const key = match[1];
            if (!keysHandled.has(key)) {
                finalLines.unshift(lines[i]);
                keysHandled.add(key);
            }
        } else if (trimmed === '...commonEn,' || trimmed === '...commonEn') {
             // Special case for spread
             finalLines.unshift(lines[i]);
        } else if (trimmed && !trimmed.startsWith('//')) {
             // Other stuff that isn't a key or comment? (e.g. empty lines)
             finalLines.unshift(lines[i]);
        } else {
             // comments or empty lines - keep them?
             finalLines.unshift(lines[i]);
        }
    }

    return prefix + finalLines.join('\n') + suffix;
}

// 1. DEDUPLICATE commonEn
const commonEnMatch = content.match(/const commonEn = (\{[\s\S]*?\});/);
if (commonEnMatch) {
    const fixed = deduplicateObject(commonEnMatch[1]);
    content = content.replace(commonEnMatch[1], fixed);
}

// 2. DEDUPLICATE si object
const siMatch = content.match(/si: (\{[\s\S]*?\})\s*,\s*ta:/);
if (siMatch) {
    const fixed = deduplicateObject(siMatch[1]);
    content = content.replace(siMatch[1], fixed);
}

// 3. DEDUPLICATE ta object
const taMatch = content.match(/ta: (\{[\s\S]*?\})\s*\n\s*\}/);
if (taMatch) {
    const fixed = deduplicateObject(taMatch[1]);
    content = content.replace(taMatch[1], fixed);
}

fs.writeFileSync(path, content);
console.log('Deduplication Complete');
