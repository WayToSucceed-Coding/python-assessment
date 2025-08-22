// ----------------------
// Global state
// ----------------------
let codeMirrorEditor = null;
let pyodide = null;

let currentModuleData = null;
let linearItems = [];
let currentItemIndex = 0;
const answeredMap = new Map(); // index -> {status, topic}
const codeMap = new Map();     // index -> user code

// DOM elements
const moduleInfo = document.getElementById('moduleInfo');
const progressIndex = document.getElementById('progressIndex');
const progressTotal = document.getElementById('progressTotal');
const progressBar = document.getElementById('progressBar');
const skipBtn = document.getElementById('skipBtn');
const submitBtn = document.getElementById('submitBtn');
const nextBtn = document.getElementById('nextBtn');
const prevBtn = document.getElementById('prevBtn');

const mcqView = document.getElementById('mcqView');
const mcqQuestionEl = document.getElementById('mcqQuestion');
const mcqOptionsEl = document.getElementById('mcqOptions');
const mcqExplanationEl = document.getElementById('mcqExplanation');

const codeView = document.getElementById('codeView');
const taskTitle = document.getElementById('taskTitle');
const taskDescription = document.getElementById('taskDescription');
const runBtn = document.getElementById('runBtn');
const codeFeedback = document.getElementById('codeFeedback');
const codeFeedbackText = document.getElementById('codeFeedbackText');
const questionNav = document.getElementById('questionNav');

// ----------------------
// Utilities
// ----------------------
function htmlToElement(html) {
    const template = document.createElement('template');
    template.innerHTML = html.trim();
    return template.content.firstChild;
}

function setOutputs(payload) {
    if (!payload) {
        codeFeedback.style.display = 'none';
        codeFeedback.className = 'out';
        codeFeedbackText.textContent = '';
        return;
    }
    const { message = '', status } = payload;
    codeFeedback.style.display = '';
    codeFeedbackText.textContent = message;
    codeFeedback.className = `out ${status === 'correct' ? 'correct' : status === 'error' ? 'incorrect' : ''}`;
}

function escapeForPre(value) {
    try {
        if (typeof value === 'string') return value;
        return JSON.stringify(value, null, 2);
    } catch (_) {
        return String(value);
    }
}

function deepEqual(a, b) {
    if (a === b) return true;
    if (typeof a !== typeof b) return false;
    if (Array.isArray(a) && Array.isArray(b)) {
        if (a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
        return true;
    }
    if (a && b && typeof a === 'object') {
        const ka = Object.keys(a);
        const kb = Object.keys(b);
        if (ka.length !== kb.length) return false;
        for (const k of ka) if (!deepEqual(a[k], b[k])) return false;
        return true;
    }
    return false;
}

// ----------------------
// Module loading & UI
// ----------------------
async function loadModuleIntoUI() {
    try {
        const resp = await fetch('modules/demo-module.json', { cache: 'no-store' });
        currentModuleData = resp.ok ? await resp.json() : EMBEDDED_DEMO_MODULE;
        moduleInfo.textContent = currentModuleData.moduleName || 'Demo Module';
        buildLinearItems();
        currentItemIndex = 0;
        renderCurrentItem();
    } catch (err) {
        console.error(err);
        moduleInfo.textContent = 'Error loading module';
    }
}

function buildLinearItems() {
    linearItems = [];
    if (!currentModuleData) return;
    (currentModuleData.mcqs || []).forEach(q => linearItems.push({ type: 'mcq', data: q }));
    (currentModuleData.codeTasks || []).forEach(t => linearItems.push({ type: 'code', data: t }));
    progressTotal.textContent = String(linearItems.length);
    answeredMap.clear();
    codeMap.clear();
    renderQuestionNav();
}

function renderCurrentItem() {
    setOutputs();
    if (!linearItems.length || currentItemIndex < 0 || currentItemIndex >= linearItems.length) return;

    progressIndex.textContent = String(currentItemIndex + 1);
    if (progressBar && linearItems.length > 0) {
        const pct = Math.round((currentItemIndex / linearItems.length) * 100);
        progressBar.style.width = `${Math.min(100, pct)}%`;
    }

    const item = linearItems[currentItemIndex];
    if (item.type === 'mcq') renderMcqItem(item.data);
    else renderCodeItem(item.data);

    highlightQuestionNav();
}

function renderQuestionNav() {
    if (!questionNav) return;
    questionNav.innerHTML = '';
    linearItems.forEach((it, idx) => {
        const btn = document.createElement('button');
        btn.className = 'qbtn' + (it.type === 'code' ? ' code' : '');
        btn.textContent = (idx + 1).toString();
        const status = answeredMap.get(idx)?.status;
        if (status) btn.classList.add('done');
        if (idx === currentItemIndex) btn.classList.add('active');
        btn.onclick = () => { currentItemIndex = idx; renderCurrentItem(); };
        questionNav.appendChild(btn);
    });
}

function highlightQuestionNav() {
    if (!questionNav) return;
    Array.from(questionNav.children).forEach((c, i) => {
        c.classList.toggle('active', i === currentItemIndex);
        const status = answeredMap.get(i)?.status;
        c.classList.toggle('done', Boolean(status));
    });
}

// ----------------------
// MCQ Rendering
// ----------------------
function renderMcqItem(mcq) {
    mcqView.style.display = '';
    codeView.style.display = 'none';
    mcqQuestionEl.textContent = mcq.question || '';
    mcqExplanationEl.textContent = '';
    mcqExplanationEl.className = 'explanation muted';
    mcqOptionsEl.innerHTML = '';

    (mcq.options || []).forEach((opt, i) => {
        const id = `opt_${currentItemIndex}_${i}`;
        const wrapper = htmlToElement(`
            <label style="display:flex;gap:6px;align-items:flex-start;">
                <input type="radio" name="mcq_${currentItemIndex}" value="${i}" id="${id}" />
                <span>${opt}</span>
            </label>
        `);
        mcqOptionsEl.appendChild(wrapper);
    });

    if (answeredMap.has(currentItemIndex)) {
        mcqOptionsEl.querySelectorAll('input[type=radio]').forEach(input => input.disabled = true);
    }
}

// ----------------------
// Code Rendering
// ----------------------
function renderCodeItem(task) {
    mcqView.style.display = 'none';
    codeView.style.display = '';
    taskTitle.textContent = task.title || '';
    taskDescription.textContent = task.description || '';

    const savedCode = codeMap.get(currentItemIndex);
    const starter = savedCode || task.starterCode || '# Write your solution here\n';
    if (codeMirrorEditor) {
        codeMirrorEditor.setValue(starter);
        codeMirrorEditor.setOption('readOnly', answeredMap.has(currentItemIndex));
        codeMirrorEditor.on('change', () => {
            codeMap.set(currentItemIndex, codeMirrorEditor.getValue());
        });
    }

    submitBtn.disabled = answeredMap.has(currentItemIndex);
}

// ----------------------
// Editor setup
// ----------------------
function setupEditor() {
    codeMirrorEditor = CodeMirror.fromTextArea(document.getElementById('editor'), {
        mode: 'python',
        theme: 'default',
        lineNumbers: true,
        indentUnit: 4,
        smartIndent: true,
        tabSize: 4,
        indentWithTabs: false,
        autofocus: true,
    });
}

// ----------------------
// Pyodide Execution
// ----------------------
async function ensurePyodide() {
    if (pyodide) return pyodide;
    pyodide = await loadPyodide({ indexURL: 'https://cdn.jsdelivr.net/pyodide/v0.24.1/full/' });
    return pyodide;
}

async function runCurrentTask() {
    const item = linearItems[currentItemIndex];
    if (!item || item.type !== 'code') return;

    const task = item.data;
    const code = codeMirrorEditor.getValue();

    runBtn.disabled = true;
    submitBtn.disabled = true;
    setOutputs({ message: 'Running…' });

    try {
        const pyo = await ensurePyodide();
        const prolog = `
import sys, io
_stdout_buffer = io.StringIO()
_stderr_buffer = io.StringIO()
_sys_stdout, _sys_stderr = sys.stdout, sys.stderr
sys.stdout, sys.stderr = _stdout_buffer, _stderr_buffer
`;

        const harness = code + `
from types import FunctionType
if 'solution' not in globals() or not isinstance(solution, FunctionType):
    raise NameError('Define a function named "solution"')
`;

        await pyo.runPythonAsync(prolog + harness);

        const testCases = task.testCases || [];
        let allPassed = true;
        const lines = [];

        for (let i = 0; i < testCases.length; i++) {
            const t = testCases[i];
            const argsArray = Array.isArray(t.input) ? t.input : [t.input];
            const pyArgs = JSON.stringify(argsArray);
            const pyExpected = JSON.stringify(t.expected);

            const snippet = `
import json
_actual = solution(*json.loads('''${pyArgs}'''))
_expected = json.loads('''${pyExpected}''')
_json_actual = json.dumps(_actual)
_json_expected = json.dumps(_expected)
`;
            try {
                await pyo.runPythonAsync(snippet);
                const actualJson = pyo.globals.get('_json_actual');
                const expectedJson = pyo.globals.get('_json_expected');
                const actual = JSON.parse(actualJson.toString());
                const expected = JSON.parse(expectedJson.toString());
                const pass = deepEqual(actual, expected);
                if (!pass) allPassed = false;
                lines.push(`Test ${i + 1}: ${pass ? 'PASS' : 'FAIL'}\n  input: ${escapeForPre(argsArray)}\n  expected: ${escapeForPre(expected)}\n  actual:   ${escapeForPre(actual)}`);
                pyo.globals.delete('_json_actual');
                pyo.globals.delete('_json_expected');
            } catch (e) {
                allPassed = false;
                lines.push(`Test ${i + 1}: ERROR\n  input: ${escapeForPre(argsArray)}\n  error: ${String(e)}`);
            }
        }

        await pyo.runPythonAsync(`
_out_text = _stdout_buffer.getvalue()
_err_text = _stderr_buffer.getvalue()
sys.stdout, sys.stderr = _sys_stdout, _sys_stderr
`);
        const outText = pyo.globals.get('_out_text') || '';
        const errText = pyo.globals.get('_err_text') || '';

        if (allPassed) {
            setOutputs({ message: 'Correct.' + (outText ? `\n\nOutput:\n${outText}` : ''), status: 'correct' });
            answeredMap.set(currentItemIndex, { status: 'correct', topic: task.topic || 'General' });
        } else {
            const firstIssue = lines.find(l => l.includes('FAIL') || l.includes('ERROR')) || 'Error in tests.';
            const extra = errText ? `\n${errText}` : '';
            setOutputs({ message: `${firstIssue}${extra}`, status: 'error' });
            answeredMap.set(currentItemIndex, { status: 'incorrect', topic: task.topic || 'General' });
        }

        renderQuestionNav();
        checkAllAnswered();
        codeMirrorEditor.setOption('readOnly', true);

    } catch (err) {
        setOutputs({ message: `Error: ${err}`, status: 'error' });
        answeredMap.set(currentItemIndex, { status: 'incorrect', topic: item.data.topic || 'General' });
        renderQuestionNav();
        checkAllAnswered();
    } finally {
        runBtn.disabled = false;
        submitBtn.disabled = false;
    }
}

// ----------------------
// Analysis
// ----------------------
function checkAllAnswered() {
    if (answeredMap.size === linearItems.length) showAnalysis();
}

function showAnalysis() {
    let correct = 0, incorrect = 0;
    const topicMistakes = {};

    linearItems.forEach((item, idx) => {
        const result = answeredMap.get(idx);
        if (!result) return;
        if (result.status === 'correct') correct++;
        else {
            incorrect++;
            const topic = result.topic || 'General';
            if (!topicMistakes[topic]) topicMistakes[topic] = [];
            topicMistakes[topic].push(item.data.question || item.data.title);
        }
    });

    let analysisText = `You answered ${correct} out of ${linearItems.length} correctly.\n\n`;
    if (incorrect > 0) {
        analysisText += 'Questions/topics to review:\n';
        for (const topic in topicMistakes) {
            analysisText += `\n${topic}:\n`;
            topicMistakes[topic].forEach(q => analysisText += `- ${q}\n`);
        }
    } else {
        analysisText += 'Great job! You got all correct.';
    }

    // Show Analysis
    mcqView.style.display = 'none';
    codeView.style.display = 'none';
    document.getElementById('analysisView').style.display = '';
    document.getElementById('analysisContent').textContent = analysisText;

    progressIndex.textContent = 'Analysis';
    progressBar.style.width = '100%';
}


// ----------------------
// Boot
// ----------------------
async function boot() {
    setupEditor();

    skipBtn.addEventListener('click', () => {
        currentItemIndex = Math.min(currentItemIndex + 1, linearItems.length - 1);
        renderCurrentItem();
    });

    submitBtn.addEventListener('click', async () => {
        if (answeredMap.has(currentItemIndex)) {
            setOutputs({ message: 'You have already answered this question.', status: 'info' });
            return;
        }

        const item = linearItems[currentItemIndex];
        if (!item) return;

        if (item.type === 'mcq') {
            const name = `mcq_${currentItemIndex}`;
            const selected = document.querySelector(`input[name="${name}"]:checked`);
            if (!selected) {
                mcqExplanationEl.className = 'explanation incorrect';
                mcqExplanationEl.textContent = 'Please select an option.';
                return;
            }
            const chosen = Number(selected.value);
            const correct = Number(item.data.answer);
            const isCorrect = chosen === correct;
            mcqExplanationEl.className = `explanation ${isCorrect ? 'correct' : 'incorrect'}`;
            mcqExplanationEl.textContent = (isCorrect ? 'Correct. ' : 'Incorrect. ') + (item.data.explanation || '');
            answeredMap.set(currentItemIndex, { status: isCorrect ? 'correct' : 'incorrect', topic: item.data.topic || 'General' });
            renderQuestionNav();
            checkAllAnswered();
        } else if (item.type === 'code') {
            await runCurrentTask();
        }
    });

    nextBtn.addEventListener('click', () => {
        if (currentItemIndex < linearItems.length - 1) {
            currentItemIndex++;
            renderCurrentItem();
        }
    });

    prevBtn.addEventListener('click', () => {
        if (currentItemIndex > 0) {
            currentItemIndex--;
            renderCurrentItem();
        }
    });

    loadModuleIntoUI();
}

// Start
boot();
