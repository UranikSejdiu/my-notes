// Leaving a note with unsaved changes offers Save (primary), Discard and Cancel.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function renderConfirmDialog(root) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, 'src/components/ConfirmDialog.tsx'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const slots = []; let cursor = 0;
  const toasts = [];
  const jsx = (type, props) => ({ type, props });
  const mocks = {
    react: {
      useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], value => { slots[i] = value; }]; },
      useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial }; },
    },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Pressable: 'Pressable', Modal: 'Modal', View: 'View', ScrollView: 'ScrollView' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    'sonner-native': { toast: { error: message => toasts.push(message) } },
    '../lib/theme': { useThemeVariables: () => ({}) },
    '../lib/usePageMargins': { usePageMargins: () => ({ marginLeft: 16, marginRight: 16 }) },
    './ui/Button': { Button: 'Button' }, './AppAlerts': { AppAlerts: 'AppAlerts' }, './ui/Typography': { Text: 'Text' },
  };
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports, require: id => {
    if (!(id in mocks)) throw new Error('Unexpected dependency ' + id);
    return mocks[id];
  } });
  return props => {
    cursor = 0;
    const tree = module.exports.ConfirmDialog(props);
    const buttons = [];
    const walk = node => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) return node.forEach(walk);
      if (node.type === 'Button') buttons.push(node.props);
      walk(node.props?.children);
    };
    walk(tree);
    return { buttons, toasts };
  };
}

module.exports = async function checkLeaveDialog(root) {
  const render = renderConfirmDialog(root);
  const calls = [];
  let finishSave;
  const props = {
    visible: true, title: 'Save changes?', message: 'You have unsaved changes. Save them before leaving?',
    confirmLabel: 'Save', cancelLabel: 'Cancel', secondaryLabel: 'Discard changes',
    onClose: () => calls.push('cancel'),
    onSecondary: async () => { calls.push('discard'); },
    onConfirm: () => new Promise(resolve => { calls.push('save'); finishSave = resolve; }),
  };
  let { buttons } = render(props);
  assert.deepEqual(buttons.map(button => button.label), ['Cancel', 'Discard changes', 'Save'], 'Save is the last, primary action');
  assert.deepEqual(buttons.map(button => button.variant), ['text', 'secondary', 'primary']);
  buttons[2].onPress();
  ({ buttons } = render(props));
  assert.equal(buttons[2].busy, true, 'Save shows progress');
  assert.equal(buttons[1].disabled, true, 'Discard cannot run while saving');
  assert.equal(buttons[0].disabled, true);
  buttons[1].onPress();
  assert.deepEqual(calls, ['save'], 'A second action is ignored while one is running');
  finishSave(); await new Promise(setImmediate);
  ({ buttons } = render(props));
  assert.equal(buttons[2].busy, false);
  buttons[1].onPress(); await new Promise(setImmediate);
  buttons[0].onPress();
  assert.deepEqual(calls, ['save', 'discard', 'cancel']);
  // Without a secondary action the dialog keeps its two-button form (delete, import, permissions).
  ({ buttons } = render({ ...props, secondaryLabel: undefined, onSecondary: undefined, confirmLabel: 'Delete', destructive: true }));
  assert.deepEqual(buttons.map(button => [button.label, button.variant]), [['Cancel', 'text'], ['Delete', 'destructive']]);

  // Both note screens wire the leave dialog to the existing save path, which
  // commits through the draft session, and keep Discard as the secondary action.
  for (const screen of ['editor', 'checklist']) {
    const source = fs.readFileSync(path.join(root, `app/(notes)/${screen}.tsx`), 'utf8');
    const dialog = source.slice(source.lastIndexOf('<ConfirmDialog'));
    assert.match(dialog, /confirmLabel=\{confirmState\?\.kind === "delete" \? "Delete" : "Save"\}/, `${screen}: Save is the primary leave action`);
    assert.match(dialog, /onConfirm=\{confirmState\?\.kind === "delete" \? handleConfirmDelete : handleConfirmSave\}/, screen);
    assert.match(dialog, /secondaryLabel=\{confirmState\?\.kind === "discard" \? "Discard changes" : undefined\}/, screen);
    assert.match(dialog, /onSecondary=\{confirmState\?\.kind === "discard" \? handleConfirmDiscard : undefined\}/, screen);
    const save = source.slice(source.indexOf('const handleConfirmSave'), source.indexOf('}, [persistNote]);'));
    assert.match(save, /const pending = pendingRemoveActionRef\.current \?\? undefined;\s+await persistNote\(undefined, pending\);/, `${screen}: Save resumes the navigation the user started`);
    const persist = source.slice(source.indexOf('const persistNote'), source.indexOf('const handleSave'));
    assert.match(persist, /await draftRef\.current\.finish\(/, `${screen}: saving clears draft recovery only when the note commits`);
    assert.match(persist, /if \(leave \|\| archived !== undefined\) \{\s+allowRemoval\(\);/, `${screen}: Save keeps the note open unless leaving or archiving`);
    assert.match(persist, /if \(leave\) leave\(\);\s+else router\.back\(\);/);
    assert.match(persist, new RegExp(`draftRef\\.current = draftSession\\("${screen === 'editor' ? 'text' : 'checklist'}", savedId\\)`), `${screen}: edits after Save are recovered again`);
    assert.match(persist, /catch \{\s+setSaveError\([^)]*\);\s+return false;/, `${screen}: a failed save stays on the note with its error`);
    const discard = source.slice(source.indexOf('const handleConfirmDiscard'), source.indexOf('const persistNote'));
    assert.match(discard, /await draftRef\.current\.finish\(async \(\) => \{\}\)/, `${screen}: Discard still clears the draft`);
    assert.match(source, /accessibilityLabel="Back to notes"/, `${screen}: back button names its destination`);
    assert.match(source, /<ActivityIndicator color=\{colors\.primary\} accessibilityLabel="Loading note" \/>/, `${screen}: loading uses the shared spinner`);
    assert.doesNotMatch(source, /Leave anyway\?/);
  }
  console.log('Passed leave dialog: Save, Discard and Cancel actions, busy locking, and the note screens\' save and draft wiring.');
};
