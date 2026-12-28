/**
 * Unified External Lab Engine Adapter for Subject Archipelago.
 *
 * Default provider: PhET Interactive Simulations (Simplified Chinese HTML5, CC BY 4.0 non-commercial).
 * Commercial switch: NOBOOK Open Platform (https://open.nobook.com) via window.__STARRY_LAB_PROVIDER__
 * or local test override URLs.
 *
 * Host integration example for NOBOOK Open Platform:
 *   window.__STARRY_LAB_PROVIDER__ = {
 *     provider: 'nobook',
 *     label: 'NOBOOK 虚拟实验室',
 *     async resolveUrl({ subject, id, nobookPid }) {
 *       const res = await fetch(`/api/nobook/embed?subject=${subject}&pid=${nobookPid}`);
 *       const { url } = await res.json();
 *       return url;
 *     }
 *   };
 */

const OVERRIDE_KEY = 'starry.islands.labProvider.v1';

export const LAB_CATALOG = {
  physics: [
    {
      id: 'circuit',
      title: '直流电路实验台',
      short: '⚡ 直流电路',
      desc: '自由拖拽电池、导线、开关、灯泡、电阻、电流表、电压表与真实导体，搭建任意串并联电路。',
      phetSlug: 'circuit-construction-kit-dc-virtual-lab',
      nobookPid: 'nb_physics_electric_diy',
      localKey: 'circuit'
    },
    {
      id: 'optics-geo',
      title: '几何光学实验室',
      short: '🔍 几何光学',
      desc: '调节凸透镜、凹透镜与球面镜的焦距与曲率，实时观察蜡烛光源的实像、虚像与光屏成像。',
      phetSlug: 'geometric-optics',
      phetScreen: 1,
      nobookPid: 'nb_physics_optics_diy',
      localKey: 'optics'
    },
    {
      id: 'optics-bend',
      title: '折射与三棱镜色散',
      short: '🌈 光的折射',
      desc: '用激光器、水/玻璃介质、三棱镜、量角器与光强计探索折射定律、全反射与彩虹色散。',
      phetSlug: 'bending-light',
      phetScreen: 1,
      nobookPid: 'nb_physics_optics_diy',
      localKey: 'optics'
    },
    {
      id: 'springs',
      title: '质量与弹簧实验室',
      short: '🧲 质量与弹簧',
      desc: '悬挂不同质量砝码，用直尺与秒表验证胡克定律，支持地球、月球、木星重力实时对比。',
      phetSlug: 'masses-and-springs',
      phetScreen: 1,
      nobookPid: 'nb_physics_mechanics_diy',
      localKey: 'mechanics'
    },
    {
      id: 'balance',
      title: '杠杆平衡实验室',
      short: '⚖ 杠杆平衡',
      desc: '摆放砖块、灭火器与神秘物块探索力矩平衡规律，含多级趣味称重挑战。',
      phetSlug: 'balancing-act',
      phetScreen: 1,
      nobookPid: 'nb_physics_mechanics_diy',
      localKey: 'mechanics'
    }
  ],
  chemistry: [
    {
      id: 'ph-scale',
      title: '酸碱 pH 烧杯实验台',
      short: '🧪 pH 烧杯台',
      desc: '真实烧杯配滴管、水龙头稀释与电子 pH 探头，混合 12 种常见溶液观测酸碱度与分子离子比例。',
      phetSlug: 'ph-scale',
      phetScreen: 1,
      nobookPid: 'nb_chem_junior_diy',
      localKey: 'lab'
    },
    {
      id: 'acid-base',
      title: '酸碱溶液与导电实验',
      short: '⚡ 酸碱与导电',
      desc: '对比强酸、弱酸、强碱与弱碱的电离程度，用真实 pH 试纸蘸液比色并接入灯泡测溶液导电性。',
      phetSlug: 'acid-base-solutions',
      phetScreen: 1,
      nobookPid: 'nb_chem_junior_diy',
      localKey: 'lab'
    },
    {
      id: 'concentration',
      title: '溶液浓度与结晶实验',
      short: '💧 浓度与结晶',
      desc: '摇瓶撒入固体溶质或滴加浓液，通过加水稀释与加热蒸发观察过饱和结晶沉淀与吸光度读数。',
      phetSlug: 'concentration',
      nobookPid: 'nb_chem_junior_diy',
      localKey: 'lab'
    },
    {
      id: 'states',
      title: '加热炉与三态相变台',
      short: '🔥 加热与相变',
      desc: '操控底部加热/制冷炉与顶部压力活塞，在温度计与气压计下观察水、氧、氖、氩的固液气相变。',
      phetSlug: 'states-of-matter',
      phetScreen: 1,
      nobookPid: 'nb_chem_junior_diy',
      localKey: 'lab'
    },
    {
      id: 'molecule',
      title: '3D 分子建造实验台',
      short: '⚛ 3D 分子建造',
      desc: '自由拼接常见无机与有机分子，随时切换真实 3D 球棍模型与空间填充视图旋转观察。',
      phetSlug: 'build-a-molecule',
      phetScreen: 1,
      nobookPid: 'nb_chem_junior_diy',
      localKey: 'lab'
    }
  ]
};

export function phetChineseUrl(slug, initialScreen) {
  const base = `https://phet.colorado.edu/sims/html/${slug}/latest/${slug}_zh_CN.html`;
  return initialScreen ? `${base}?initialScreen=${initialScreen}` : base;
}

export function readNobookOverrides() {
  try {
    const raw = JSON.parse(localStorage.getItem(OVERRIDE_KEY));
    if (raw && typeof raw === 'object') return raw;
  } catch { /* ignore storage errors */ }
  return { physicsUrl: '', chemistryUrl: '' };
}

export function saveNobookOverrides(next) {
  try {
    localStorage.setItem(OVERRIDE_KEY, JSON.stringify({
      physicsUrl: String(next.physicsUrl || '').trim(),
      chemistryUrl: String(next.chemistryUrl || '').trim()
    }));
  } catch { /* ignore */ }
}

export function getActiveProviderMeta(subject) {
  const hostCfg = typeof window !== 'undefined' ? window.__STARRY_LAB_PROVIDER__ : null;
  if (hostCfg && hostCfg.provider === 'nobook') {
    return {
      provider: 'nobook',
      label: hostCfg.label || 'NOBOOK 虚拟实验室',
      attribution: '仿真引擎：NOBOOK 虚拟实验室（开放平台接入）'
    };
  }
  const ov = readNobookOverrides();
  const customUrl = subject === 'physics' ? ov.physicsUrl : ov.chemistryUrl;
  if (customUrl && /^https?:\/\//i.test(customUrl)) {
    return {
      provider: 'nobook-url',
      label: 'NOBOOK / 自定义实验台',
      attribution: '仿真引擎：外部接入实验台（NOBOOK 开放平台兼容模式）'
    };
  }
  return {
    provider: 'phet',
    label: 'PhET 官方中文仿真',
    attribution: '仿真引擎：PhET Interactive Simulations（科罗拉多大学，教学演示免费）· 已预留 NOBOOK 开放平台接入接口'
  };
}

export async function resolveExperimentUrl(subject, item) {
  const hostCfg = typeof window !== 'undefined' ? window.__STARRY_LAB_PROVIDER__ : null;
  if (hostCfg && typeof hostCfg.resolveUrl === 'function') {
    const url = await hostCfg.resolveUrl({ subject, id: item.id, nobookPid: item.nobookPid });
    if (url && /^https?:\/\//i.test(url)) return { url, provider: hostCfg.provider || 'nobook' };
  }
  const ov = readNobookOverrides();
  const customUrl = subject === 'physics' ? ov.physicsUrl : ov.chemistryUrl;
  if (customUrl && /^https?:\/\//i.test(customUrl)) {
    return { url: customUrl, provider: 'nobook-url' };
  }
  return { url: phetChineseUrl(item.phetSlug, item.phetScreen), provider: 'phet' };
}
