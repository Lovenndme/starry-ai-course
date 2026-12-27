import test from 'node:test';
import assert from 'node:assert/strict';
import { groupFiles, tablePreview, compareText, canRender, canInspect, isHtml } from '../src/lib/xiaolanFiles.ts';

test('文件版本按相对路径归组，重用不会产生新版本，同名输入不合并', () => {
  const file = { name:'one', title:'首页.html', relativePath:'outputs/首页.html', kind:'file' };
  const same = { ...file, name:'two', relativePath: '首页.html' };
  const upload = { ...file, name:'three', kind:'attachment' };
  const final = { ...file, name:'four' };
  assert.deepEqual(groupFiles([{media:[file, same]}, {media:[upload,final]}, {media:[{...file,kind:'attachment'}]}]),
    [[file,final], [upload], [same]]);
  assert.equal(isHtml(file),true);
  assert.equal(canInspect(upload),true);
  assert.equal(canRender(upload),false);
  assert.equal(canInspect({...file, draft:true}), true);
  assert.equal(isHtml({...file, draft:true}), false);
  for (const title of ['首页.html','动画.svg','说明.md','数据.csv','数据.tsv','照片.png','影片.mp4']) {
    assert.equal(canRender({...file, draft:true, title}), false);
  }
  assert.equal(canInspect({...file, draft:true, title:'绘画.png'}),false);
  assert.equal(canInspect({...file, title:'表格.xlsx'}), false);
  for (const title of ['结构.svg','画面.png','清单.md','数据.csv','短片.mp4']) assert.equal(canRender({...file,title}),true);
});

test('源码对比保留原始行号与空行，能够重建两份文件，限制最坏情况开销', () => {
  const diff = compareText('页头\r\n旧的\r\n页脚', '页头\n新的\n多一行\n页脚');
  assert.equal(diff.added,2);
  assert.equal(diff.removed,1);
  assert.deepEqual(diff.lines.map(l => [l.left,l.right]), [[1,1],[2,undefined],[undefined,2],[undefined,3],[3,4]]);
  for (const a of ['', 'x', 'x\n', 'x\ny\nx', '\n\n', '日\n月\n星']) {
    for (const b of ['x\nz', '\n', 'x\nx\ny\n', '日\n星\n月', '']) {
      const {lines} = compareText(a,b);
      assert.equal(lines.filter(l => l.type !== 'add').map(l => l.text).join('\n'),a);
      assert.equal(lines.filter(l => l.type !== 'remove').map(l => l.text).join('\n'),b);
    }
  }
  assert.equal(compareText('a\n'.repeat(1800), 'b\n'.repeat(1800)),null);
  assert.equal(compareText('a\n'.repeat(8000),''),null);
});

test('表格预览保留 BOM、中文、引号、换行和空白单元格的含义，限制渲染行列', () => {
  const values = tablePreview('\ufeff日期,备注\r\n1,"晴,多云"\r\n2,"说""好""\n再见"\r\n,\r\n', ',');
  assert.deepEqual(values.rows,[['日期','备注'],['1','晴,多云'],['2','说"好"\n再见'],['','']]);
  assert.equal(values.limited,false);
  assert.deepEqual(tablePreview('甲\t乙\n3\t=123','\t').rows, [['甲','乙'],['3','=123']]);
  const sample = tablePreview(('a,'.repeat(80)+'\n').repeat(300),',');
  assert.equal(sample.limited,true);
  assert.equal(sample.rows.length,201);
  assert.equal(sample.rows[0].length,25);
});
