/**
 * Fetch and clean MIT open-source datasets for the Subject Archipelago labs:
 *  - Bowserinator/Periodic-Table-JSON (MIT) -> src/islands/data/elements.json
 *  - chinese-poetry/chinese-poetry (MIT)    -> src/islands/data/poems.json
 */
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'src/islands/data');
mkdirSync(OUT, { recursive: true });

/* ---------- 1. Periodic Table (118 elements) ---------- */
const ZH_NAMES = (
  '氢氦锂铍硼碳氮氧氟氖钠镁铝硅磷硫氯氩钾钙钪钛钒铬锰铁钴镍铜锌镓锗砷硒溴氪铷锶钇锆铌钼锝钌铑钯银镉铟锡锑碲碘氙' +
  '铯钡镧铈镨钕钷钐铕钆铽镝钬铒铥 ytterbium 镥铪钽钨铼锇铱铂金汞铊铅铋钋砹氡钫镭锕钍镤铀镎钚镅锔锫锎锿镄钔锘铹𬬻𬭊𬭳𬭛𬭶鿏𫟼𬬭鿔鿭𫓧镆𫟷鿬鿫'
).replace(' ytterbium ', '镱');
const ELEMENT_ZH = [...ZH_NAMES];
if (ELEMENT_ZH.length !== 118) {
  throw new Error(`Expected 118 Chinese element names, got ${ELEMENT_ZH.length}`);
}

const CAT_ZH = {
  'diatomic nonmetal': ['非金属', 'nonmetal'],
  'polyatomic nonmetal': ['非金属', 'nonmetal'],
  'noble gas': ['稀有气体', 'noble'],
  'alkali metal': ['碱金属', 'alkali'],
  'alkaline earth metal': ['碱土金属', 'alkaline'],
  'metalloid': ['准金属', 'metalloid'],
  'post-transition metal': ['贫金属', 'post'],
  'transition metal': ['过渡金属', 'transition'],
  'lanthanide': ['镧系元素', 'lanthanide'],
  'actinide': ['锕系元素', 'actinide']
};
const PHASE_ZH = { Gas: '气态', Liquid: '液态', Solid: '固态' };

const FUN_NOTES = {
  H: '宇宙中含量最多的元素，能和水、氧气发生剧烈燃烧。',
  He: '比空气轻且不燃烧，常用来充气球，吸入会让声音变尖。',
  Li: '最轻的金属，手机与电动车锂电池的核心成员。',
  C: '生命的骨架元素，既能组成松软的石墨，也能变成坚硬的金刚石。',
  N: '约占空气体积的 78%，液氮温度低至 -196℃。',
  O: '呼吸与燃烧都离不开它，约占空气体积的 21%。',
  F: '最活泼的非金属元素，含氟牙膏里微量氟能保护牙齿。',
  Ne: '通电后会发出明亮的橙红色霓虹光。',
  Na: '极其活泼的银白色金属，放进水里会游动嘶鸣并释放氢气。',
  Mg: '点燃后会发出耀眼白光，常用在信号弹和烟花里。',
  Al: '地壳中含量最多的金属，轻巧耐腐蚀，常用来造飞机外壳。',
  Si: '沙子和石英的主要成分，也是电脑芯片的基石。',
  P: '白磷燃点极低，红磷用在安全火柴盒的擦火纸上。',
  S: '淡黄色晶体，火山口附近常见，是火药与硫酸的重要原料。',
  Cl: '黄绿色有刺激气味的气体，常用于自来水消毒。',
  Ar: '空气中含量最多的稀有气体，常充在灯泡里保护灯丝。',
  K: '比钠更活泼，植物生长三大营养元素之一，焰色呈浅紫色。',
  Ca: '骨骼、牙齿、大理石和鸡蛋壳里都富含钙元素。',
  Fe: '人类用得最多的金属，血液里搬运氧气的血红蛋白也含铁。',
  Cu: '紫红色金属，导电性极佳，电线大多用铜制成，焰色呈蓝绿色。',
  Zn: '常镀在铁表面防锈，与稀酸反应能稳定制取氢气。',
  Ag: '导电和导热性最好的金属，古代常用来铸银币和做镜子。',
  I: '紫黑色固体，遇淀粉会立刻变成深蓝色。',
  Au: '化学性质极稳定，延展性极强，一克黄金能拉成几公里金丝。',
  Hg: '常温下唯一的液态金属，俗称水银。',
  Pb: '密度大且柔软，曾用来挡 X 射线。',
  U: '重放射性元素，核电站发电的重要燃料。'
};

console.log('Fetching Periodic-Table-JSON (MIT)...');
const ptRes = await fetch('https://raw.githubusercontent.com/Bowserinator/Periodic-Table-JSON/master/PeriodicTableJSON.json');
if (!ptRes.ok) throw new Error(`Periodic table fetch failed: ${ptRes.status}`);
const ptRaw = await ptRes.json();

const elements = ptRaw.elements
  .filter(e => e.number >= 1 && e.number <= 118)
  .map(e => {
    const [catZh, catKey] = CAT_ZH[e.category] || ['未知分类', 'unknown'];
    return {
      n: e.number,
      s: e.symbol,
      zh: ELEMENT_ZH[e.number - 1],
      en: e.name,
      m: Number(Number(e.atomic_mass).toFixed(2)),
      c: catKey,
      cz: catZh,
      p: PHASE_ZH[e.phase] || '固态',
      x: e.xpos,
      y: e.ypos,
      sh: e.shells,
      note: FUN_NOTES[e.symbol] || `${ELEMENT_ZH[e.number - 1]}（${e.symbol}），原子序数 ${e.number}，属于${catZh}，常温下通常为${PHASE_ZH[e.phase] || '固态'}。`
    };
  });

writeFileSync(path.join(OUT, 'elements.json'), JSON.stringify(elements));
console.log(`Wrote elements.json (${elements.length} elements)`);

/* ---------- 2. Chinese Poetry Corpus (MIT) ---------- */
const tmp = path.join(os.tmpdir(), 'starry-opencc');
if (!existsSync(path.join(tmp, 'node_modules/opencc-js'))) {
  console.log('Installing opencc-js in temp dir for Traditional->Simplified conversion...');
  mkdirSync(tmp, { recursive: true });
  writeFileSync(path.join(tmp, 'package.json'), '{"private":true}');
  execSync('npm install --no-audit --no-fund --loglevel=error opencc-js', { cwd: tmp, stdio: 'inherit' });
}
const req = createRequire(import.meta.url);
const OpenCC = req(path.join(tmp, 'node_modules/opencc-js'));
const t2s = OpenCC.Converter({ from: 't', to: 'cn' });

const K12_CORE = [
  ['静夜思', '李白', '唐', ['床前明月光', '疑是地上霜', '举头望明月', '低头思故乡']],
  ['春晓', '孟浩然', '唐', ['春眠不觉晓', '处处闻啼鸟', '夜来风雨声', '花落知多少']],
  ['登鹳雀楼', '王之涣', '唐', ['白日依山尽', '黄河入海流', '欲穷千里目', '更上一层楼']],
  ['咏鹅', '骆宾王', '唐', ['鹅鹅鹅', '曲项向天歌', '白毛浮绿水', '红掌拨清波']],
  ['咏柳', '贺知章', '唐', ['碧玉妆成一树高', '万条垂下绿丝绦', '不知细叶谁裁出', '二月春风似剪刀']],
  ['望庐山瀑布', '李白', '唐', ['日照香炉生紫烟', '遥看瀑布挂前川', '飞流直下三千尺', '疑是银河落九天']],
  ['早发白帝城', '李白', '唐', ['朝辞白帝彩云间', '千里江陵一日还', '两岸猿声啼不住', '轻舟已过万重山']],
  ['赠汪伦', '李白', '唐', ['李白乘舟将欲行', '忽闻岸上踏歌声', '桃花潭水深千尺', '不及汪伦送我情']],
  ['黄鹤楼送孟浩然之广陵', '李白', '唐', ['故人西辞黄鹤楼', '烟花三月下扬州', '孤帆远影碧空尽', '唯见长江天际流']],
  ['绝句', '杜甫', '唐', ['两个黄鹂鸣翠柳', '一行白鹭上青天', '窗含西岭千秋雪', '门泊东吴万里船']],
  ['春夜喜雨', '杜甫', '唐', ['好雨知时节', '当春乃发生', '随风潜入夜', '润物细无声', '野径云俱黑', '江船火独明', '晓看红湿处', '花重锦官城']],
  ['望岳', '杜甫', '唐', ['岱宗夫如何', '齐鲁青未了', '造化钟神秀', '阴阳割昏晓', '荡胸生曾云', '决眦入归鸟', '会当凌绝顶', '一览众山小']],
  ['泊船瓜洲', '王安石', '宋', ['京口瓜洲一水间', '钟山只隔数重山', '春风又绿江南岸', '明月何时照我还']],
  ['元日', '王安石', '宋', ['爆竹声中一岁除', '春风送暖入屠苏', '千门万户曈曈日', '总把新桃换旧符']],
  ['梅花', '王安石', '宋', ['墙角数枝梅', '凌寒独自开', '遥知不是雪', '为有暗香来']],
  ['题西林壁', '苏轼', '宋', ['横看成岭侧成峰', '远近高低各不同', '不识庐山真面目', '只缘身在此山中']],
  ['饮湖上初晴后雨', '苏轼', '宋', ['水光潋滟晴方好', '山色空蒙雨亦奇', '欲把西湖比西子', '淡妆浓抹总相宜']],
  ['惠崇春江晚景', '苏轼', '宋', ['竹外桃花三两枝', '春江水暖鸭先知', '蒌蒿满地芦芽短', '正是河豚欲上时']],
  ['水调歌头', '苏轼', '宋', ['明月几时有', '把酒问青天', '不知天上宫阙', '今夕是何年', '人有悲欢离合', '月有阴晴圆缺', '但愿人长久', '千里共婵娟']],
  ['小池', '杨万里', '宋', ['泉眼无声惜细流', '树荫照水爱晴柔', '小荷才露尖尖角', '早有蜻蜓立上头']],
  ['晓出净慈寺送林子方', '杨万里', '宋', ['毕竟西湖六月中', '风光不与四时同', '接天莲叶无穷碧', '映日荷花别样红']],
  ['宿新市徐公店', '杨万里', '宋', ['篱落疏疏一径深', '树头新绿未成阴', '儿童急走追黄蝶', '飞入菜花无处寻']],
  ['清明', '杜牧', '唐', ['清明时节雨纷纷', '路上行人欲断魂', '借问酒家何处有', '牧童遥指杏花村']],
  ['山行', '杜牧', '唐', ['远上寒山石径斜', '白云生处有人家', '停车坐爱枫林晚', '霜叶红于二月花']],
  ['江南春', '杜牧', '唐', ['千里莺啼绿映红', '水村山郭酒旗风', '南朝四百八十寺', '多少楼台烟雨中']],
  ['忆江南', '白居易', '唐', ['江南好', '风景旧曾谙', '日出江花红胜火', '春来江水绿如蓝', '能不忆江南']],
  ['赋得古原草送别', '白居易', '唐', ['离离原上草', '一岁一枯荣', '野火烧不尽', '春风吹又生', '远芳侵古道', '晴翠接荒城', '又送王孙去', '萋萋满别情']],
  ['池上', '白居易', '唐', ['小娃撑小艇', '偷采白莲回', '不解藏踪迹', '浮萍一道开']],
  ['大林寺桃花', '白居易', '唐', ['人间四月芳菲尽', '山寺桃花始盛开', '长恨春归无觅处', '不知转入此中来']],
  ['九月九日忆山东兄弟', '王维', '唐', ['独在异乡为异客', '每逢佳节倍思亲', '遥知兄弟登高处', '遍插茱萸少一人']],
  ['送元二使安西', '王维', '唐', ['渭城朝雨浥轻尘', '客舍青青柳色新', '劝君更尽一杯酒', '西出阳关无故人']],
  ['鹿柴', '王维', '唐', ['空山不见人', '但闻人语响', '返景入深林', '复照青苔上']],
  ['相思', '王维', '唐', ['红豆生南国', '春来发几枝', '愿君多采撷', '此物最相思']],
  ['山居秋暝', '王维', '唐', ['空山新雨后', '天气晚来秋', '明月松间照', '清泉石上流', '竹喧归浣女', '莲动下渔舟', '随意春芳歇', '王孙自可留']],
  ['江雪', '柳宗元', '唐', ['千山鸟飞绝', '万径人踪灭', '孤舟蓑笠翁', '独钓寒江雪']],
  ['悯农', '李绅', '唐', ['锄禾日当午', '汗滴禾下土', '谁知盘中餐', '粒粒皆辛苦']],
  ['游子吟', '孟郊', '唐', ['慈母手中线', '游子身上衣', '临行密密缝', '意恐迟迟归', '谁言寸草心', '报得三春晖']],
  ['寻隐者不遇', '贾岛', '唐', ['松下问童子', '言师采药去', '只在此山中', '云深不知处']],
  ['出塞', '王昌龄', '唐', ['秦时明月汉时关', '万里长征人未还', '但使龙城飞将在', '不教胡马度阴山']],
  ['芙蓉楼送辛渐', '王昌龄', '唐', ['寒雨连江夜入吴', '平明送客楚山孤', '洛阳亲友如相问', '一片冰心在玉壶']],
  ['凉州词', '王翰', '唐', ['葡萄美酒夜光杯', '欲饮琵琶马上催', '醉卧沙场君莫笑', '古来征战几人回']],
  ['凉州词', '王之涣', '唐', ['黄河远上白云间', '一片孤城万仞山', '羌笛何须怨杨柳', '春风不度玉门关']],
  ['别董大', '高适', '唐', ['千里黄云白日曛', '北风吹雁雪纷纷', '莫愁前路无知己', '天下谁人不识君']],
  ['回乡偶书', '贺知章', '唐', ['少小离家老大回', '乡音无改鬓毛衰', '儿童相见不相识', '笑问客从何处来']],
  ['枫桥夜泊', '张继', '唐', ['月落乌啼霜满天', '江枫渔火对愁眠', '姑苏城外寒山寺', '夜半钟声到客船']],
  ['望天门山', '李白', '唐', ['天门中断楚江开', '碧水东流至此回', '两岸青山相对出', '孤帆一片日边来']],
  ['游园不值', '叶绍翁', '宋', ['应怜屐齿印苍苔', '小扣柴扉久不开', '春色满园关不住', '一枝红杏出墙来']],
  ['游山西村', '陆游', '宋', ['莫笑农家腊酒浑', '丰年留客足鸡豚', '山重水复疑无路', '柳暗花明又一村']],
  ['示儿', '陆游', '宋', ['死去元知万事空', '但悲不见九州同', '王师北定中原日', '家祭无忘告乃翁']],
  ['村居', '高鼎', '清', ['草长莺飞二月天', '拂堤杨柳醉春烟', '儿童散学归来早', '忙趁东风放纸鸢']],
  ['所见', '袁枚', '清', ['牧童骑黄牛', '歌声振林樾', '意欲捕鸣蝉', '忽然闭口立']],
  ['石灰吟', '于谦', '明', ['千锤万凿出深山', '烈火焚烧若等闲', '粉骨碎身浑不怕', '要留清白在人间']],
  ['竹石', '郑燮', '清', ['咬定青山不放松', '立根原在破岩中', '千磨万击还坚劲', '任尔东西南北风']],
  ['己亥杂诗', '龚自珍', '清', ['浩荡离愁白日斜', '吟鞭东指即天涯', '落红不是无情物', '化作春泥更护花']],
  ['渔歌子', '张志和', '唐', ['西塞山前白鹭飞', '桃花流水鳜鱼肥', '青箬笠', '绿蓑衣', '斜风细雨不须归']],
  ['浪淘沙', '刘禹锡', '唐', ['九曲黄河万里沙', '浪淘风簸自天涯', '如今直上银河去', '同到牵牛织女家']],
  ['望洞庭', '刘禹锡', '唐', ['湖光秋月两相和', '潭面无风镜未磨', '遥望洞庭山水翠', '白银盘里一青螺']],
  ['陋室铭', '刘禹锡', '唐', ['山不在高', '有仙则名', '水不在深', '有龙则灵']],
  ['滁州西涧', '韦应物', '唐', ['独怜幽草涧边生', '上有黄鹂深树鸣', '春潮带雨晚来急', '野渡无人舟自横']],
  ['绝句', '志南', '宋', ['古木阴中系短篷', '杖藜扶我过桥东', '沾衣欲湿杏花雨', '吹面不寒杨柳风']],
  ['春日', '朱熹', '宋', ['胜日寻芳泗水滨', '无边光景一时新', '等闲识得东风面', '万紫千红总是春']],
  ['观书有感', '朱熹', '宋', ['半亩方塘一鉴开', '天光云影共徘徊', '问渠那得清如许', '为有源头活水来']],
  ['夏日绝句', '李清照', '宋', ['生当作人杰', '死亦为鬼雄', '至今思项羽', '不肯过江东']],
  ['如梦令', '李清照', '宋', ['常记溪亭日暮', '沉醉不知归路', '兴尽晚回舟', '误入藕花深处', '争渡', '争渡', '惊起一滩鸥鹭']],
  ['西江月·夜行黄沙道中', '辛弃疾', '宋', ['明月别枝惊鹊', '清风半夜鸣蝉', '稻花香里说丰年', '听取蛙声一片', '七八个星天外', '两三点雨山前']],
  ['过零丁洋', '文天祥', '宋', ['辛苦遭逢起一经', '干戈寥落四周星', '山河破碎风飘絮', '身世浮沉雨打萍', '人生自古谁无死', '留取丹心照汗青']],
  ['白雪歌送武判官归京', '岑参', '唐', ['北风卷地白草折', '胡天八月即飞雪', '忽如一夜春风来', '千树万树梨花开']],
  ['送杜少府之任蜀州', '王勃', '唐', ['城阙辅三秦', '风烟望五津', '海内存知己', '天涯若比邻']],
  ['使至塞上', '王维', '唐', ['大漠孤烟直', '长河落日圆']],
  ['次北固山下', '王湾', '唐', ['海日生残夜', '江春入旧年', '潮平两岸阔', '风正一帆悬']],
  ['钱塘湖春行', '白居易', '唐', ['几处早莺争暖树', '谁家新燕啄春泥', '乱花渐欲迷人眼', '浅草才能没马蹄']],
  ['饮酒', '陶渊明', '晋', ['采菊东篱下', '悠然见南山', '山气日夕佳', '飞鸟相与还']],
  ['观沧海', '曹操', '汉', ['东临碣石', '以观沧海', '水何澹澹', '山岛竦峙', '日月之行', '若出其中', '星汉灿烂', '若出其里']],
  ['木兰诗', '北朝民歌', '北朝', ['唧唧复唧唧', '木兰当户织', '万里赴戎机', '关山度若飞', '朔气传金柝', '寒光照铁衣']],
  ['赤壁', '杜牧', '唐', ['折戟沉沙铁未销', '自将磨洗认前朝', '东风不与周郎便', '铜雀春深锁二乔']],
  ['秋夕', '杜牧', '唐', ['银烛秋光冷画屏', '轻罗小扇扑流萤', '天阶夜色凉如水', '卧看牵牛织女星']],
  ['乌衣巷', '刘禹锡', '唐', ['朱雀桥边野草花', '乌衣巷口夕阳斜', '旧时王谢堂前燕', '飞入寻常百姓家']],
  ['酬乐天扬州初逢席上见赠', '刘禹锡', '唐', ['沉舟侧畔千帆过', '病树前头万木春']]
];

console.log('Fetching chinese-poetry Tang 300 & Song Ci 300 (MIT)...');
const [tang300, songci300] = await Promise.all([
  fetch('https://raw.githubusercontent.com/chinese-poetry/chinese-poetry/master/%E5%85%A8%E5%94%90%E8%AF%97/%E5%94%90%E8%AF%97%E4%B8%89%E7%99%BE%E9%A6%96.json').then(r => r.json()),
  fetch('https://raw.githubusercontent.com/chinese-poetry/chinese-poetry/master/%E5%AE%8B%E8%AF%8D/%E5%AE%8B%E8%AF%8D%E4%B8%89%E7%99%BE%E9%A6%96.json').then(r => r.json())
]);

const cleanLine = raw =>
  t2s(String(raw || ''))
    .replace(/（[^）]*）|\([^)]*\)|【[^】]*】/g, '')
    .replace(/[，。！？、；：“”‘’《》·\s,.!?;:'"-]/g, '')
    .trim();

const splitLines = paras => {
  const out = [];
  for (const p of paras || []) {
    const simplified = t2s(String(p || '')).replace(/（[^）]*）|\([^)]*\)|【[^】]*】/g, '');
    for (const seg of simplified.split(/[，。！？；：、\n]/)) {
      const s = cleanLine(seg);
      if (/^[\u4e00-\u9fff]{4,9}$/.test(s)) out.push(s);
    }
  }
  return out;
};

/* Compact schema: [line, title, author, dynasty, isK12(0|1)] */
const seen = new Map();
const addLine = (line, title, author, dynasty, k12) => {
  const existing = seen.get(line);
  if (!existing) {
    seen.set(line, [line, title, author, dynasty, k12 ? 1 : 0]);
  } else if (k12 && !existing[4]) {
    existing[1] = title;
    existing[2] = author;
    existing[3] = dynasty;
    existing[4] = 1;
  }
};

for (const [title, author, dynasty, lines] of K12_CORE) {
  for (const line of lines) {
    const c = cleanLine(line);
    if (/^[\u4e00-\u9fff]{3,9}$/.test(c)) addLine(c, title, author, dynasty, 1);
  }
}
for (const item of tang300) {
  const title = t2s(item.title || '').replace(/（[^）]*）|\([^)]*\)/g, '').trim();
  const author = t2s(item.author || '').trim();
  for (const line of splitLines(item.paragraphs)) {
    addLine(line, title, author, '唐', 0);
  }
}
for (const item of songci300) {
  const title = t2s(item.rhythmic || item.title || '').trim();
  const author = t2s(item.author || '').trim();
  for (const line of splitLines(item.paragraphs)) {
    addLine(line, title, author, '宋', 0);
  }
}

const poems = [...seen.values()];
writeFileSync(path.join(OUT, 'poems.json'), JSON.stringify(poems));
const k12Count = poems.filter(p => p[4] === 1).length;
console.log(`Wrote poems.json (${poems.length} unique lines, ${k12Count} K12 core lines)`);

/* Check key flying-flower token coverage */
for (const ch of ['春', '花', '月', '风', '山', '水', '雪', '云', '酒', '日', '夜', '心']) {
  const total = poems.filter(p => p[0].includes(ch)).length;
  const core = poems.filter(p => p[4] === 1 && p[0].includes(ch)).length;
  console.log(`  令字「${ch}」: 共 ${total} 句（名句 ${core} 句）`);
}
