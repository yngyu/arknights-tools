import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { extractTagsFromOcrText, matchSingleTagBox } from './matchTags.ts';

describe('matchSingleTagBox', () => {
  it('matches class tags with タイプ suffix and OCR typos', () => {
    assert.equal(matchSingleTagBox('重装タイプ'), '重装');
    assert.equal(matchSingleTagBox('補助夕イプ'), '補助');
    assert.equal(matchSingleTagBox('先蜂タイプ'), '先鋒');
    assert.equal(matchSingleTagBox('狙 撃 タ イ プ'), '狙撃');
  });

  it('matches 2-char tags with single unique OCR confusion', () => {
    assert.equal(matchSingleTagBox('治寮'), '治療');
    assert.equal(matchSingleTagBox('幸制'), '牽制');
    assert.equal(matchSingleTagBox('火刀'), '火力');
    assert.equal(matchSingleTagBox('元索'), '元素');
  });

  it('distinguishes 上級エリート and エリート cleanly even with 1-char OCR typos', () => {
    assert.equal(matchSingleTagBox('上級エリート'), '上級エリート');
    assert.equal(matchSingleTagBox('上綴エリート'), '上級エリート');
    assert.equal(matchSingleTagBox('土級エリート'), '上級エリート');
    assert.equal(matchSingleTagBox('上汲エリート'), '上級エリート');
    assert.equal(matchSingleTagBox('エリート'), 'エリート');
  });

  it('rejects non-tag UI button labels', () => {
    assert.equal(matchSingleTagBox('キャンセル'), null);
    assert.equal(matchSingleTagBox('タグを更新'), null);
    assert.equal(matchSingleTagBox('09:00'), null);
    assert.equal(matchSingleTagBox('募集開始'), null);
  });
});

describe('extractTagsFromOcrText', () => {
  it('extracts 5 tags from typical Arknights OCR output with spaces', () => {
    const sample = `
      先 鋒 タ イ プ   火 力   近 距 離
      防 御   C0ST 回 復
    `;
    const tags = extractTagsFromOcrText(sample);
    assert.deepEqual(
      new Set(tags),
      new Set(['先鋒', '火力', '近距離', '防御', 'COST回復']),
    );
  });

  it('does not falsely emit エリート when only 上級エリート is present', () => {
    const sample = '上級エリート\n前衛タイプ\n支援';
    const tags = extractTagsFromOcrText(sample);
    assert.ok(tags.includes('上級エリート'));
    assert.ok(!tags.includes('エリート'));
  });

  it('detects both 上級エリート and エリート when both appear', () => {
    const sample = '上級エリート エリート\n医療タイプ';
    const tags = extractTagsFromOcrText(sample);
    assert.ok(tags.includes('上級エリート'));
    assert.ok(tags.includes('エリート'));
    assert.ok(tags.includes('医療'));
  });

  it('tolerates minor OCR misreads via fuzzy matching', () => {
    const sample = '強制移勤\n高速再配直\n口ボツト';
    const tags = extractTagsFromOcrText(sample);
    assert.deepEqual(
      new Set(tags),
      new Set(['強制移動', '高速再配置', 'ロボット']),
    );
  });

  it('detects 上級エリート typos without downgrading to エリート and avoids false positives on adjacent tags', () => {
    const typoTags = extractTagsFromOcrText('上綴エリート\n土級エリート\n火力');
    assert.ok(typoTags.includes('上級エリート'));
    assert.ok(!typoTags.includes('エリート'));

    // Adjacent tags concatenated without spaces must NOT falsely turn into 上級エリート
    const adjTags = extractTagsFromOcrText('重装エリート\n医療');
    assert.ok(adjTags.includes('重装'));
    assert.ok(adjTags.includes('エリート'));
    assert.ok(!adjTags.includes('上級エリート'));
  });

  it('caps extracted tags at 5', () => {
    const sample = '先鋒\n前衛\n重装\n狙撃\n術師\n医療\n特殊';
    const tags = extractTagsFromOcrText(sample);
    assert.equal(tags.length, 5);
  });
});
