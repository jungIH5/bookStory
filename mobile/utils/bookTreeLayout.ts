import { ReadBook } from '@/services/api';

// idx 기반 결정적 의사난수 — 매 렌더마다 가지 길이/기울기가 바뀌지 않도록 고정된 시드로 뽑는다.
const prand = (seed: number) => {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

// 잎(책) 테두리를 하나의 고정 초록색이 아니라, 초록 계열 범위 안에서 잎마다 살짝씩
// 다른 색으로 — 실제 나뭇잎도 색이 다 똑같지 않으니까.
const leafGreen = (seed: number, alpha = 1) => {
  const hue = 95 + prand(seed * 3.1) * 45; // 95~140: 연두 ~ 청록 느낌 초록
  const sat = 42 + prand(seed * 7.7) * 26; // 42~68%
  const light = 40 + prand(seed * 5.3) * 18; // 40~58%
  return `hsla(${hue.toFixed(0)}, ${sat.toFixed(0)}%, ${light.toFixed(0)}%, ${alpha})`;
};

export interface TreeLeaf {
  book: ReadBook;
  i: number;
  x: number;
  y: number;
  rot: number;
  stemX: number;
  stemY: number;
  color: string;
}

export interface TreeBranch {
  key: string;
  d: string;
}

export interface BookTreeLayout {
  width: number;
  svgH: number;
  trunkPath: string;
  branches: TreeBranch[];
  leaves: TreeLeaf[];
}

// 완독한 책 목록을 받아 나무(트렁크/가지/잎) 모양을 계산한다. 웹(StackTab.jsx)의
// BookTree 레이아웃 계산과 동일한 수식을 쓴다 — 플랫폼에 종속되지 않는 순수 수학이라
// 모바일(react-native-svg)에서도 그대로 재사용할 수 있다.
export function computeBookTreeLayout(books: ReadBook[]): BookTreeLayout {
  const count = books.length;
  const width = 300;
  const centerX = width / 2;

  // 책이 계속 한 덩어리로 뭉치면 포도송이처럼 보이니, 일정 권수(tierCapacity)마다
  // 새 "층"을 만들어 나무가 위로 자라도록 한다 — 아래층은 그대로 두고 그 위에 새 캐노피가 생긴다.
  const tierCapacity = 8;
  const tierCount = Math.max(1, Math.ceil(count / tierCapacity));
  const tierSpacing = 116;
  const canopyRxCap = 92;
  const baseTrunkHeight = 108;

  const trunkHeight = baseTrunkHeight + (tierCount - 1) * tierSpacing + 8;
  const svgH = Math.max(360, trunkHeight + canopyRxCap * 0.74 * 2 + 70);
  const groundY = svgH - 24;

  // 트렁크가 완전히 곧지 않고 살짝 휘어 보이도록 y에 따라 x를 사인파로 흔든다.
  const trunkX = (y: number) => centerX + 9 * Math.sin((groundY - y) / 55);
  const trunkBaseW = 30;
  const trunkTopW = 13;
  const trunkW = (y: number) => {
    const t = Math.min(1, Math.max(0, (groundY - y) / trunkHeight));
    return trunkBaseW + (trunkTopW - trunkBaseW) * t;
  };
  const tierAttachY = (t: number) => groundY - baseTrunkHeight - t * tierSpacing;

  // 층별 캐노피 정보 — 마지막 층은 아직 다 안 찼을 수 있으니 그만큼만 작게 그린다.
  const tiers: { t: number; countInTier: number; rx: number; ry: number; attachX: number; attachY: number; cy: number }[] = [];
  for (let t = 0; t < tierCount; t++) {
    const countInTier = Math.min(tierCapacity, count - t * tierCapacity);
    const rx = Math.min(canopyRxCap, 44 + Math.sqrt(countInTier) * 15);
    const ry = rx * 0.74;
    const attachY = tierAttachY(t);
    const attachX = trunkX(attachY);
    tiers.push({ t, countInTier, rx, ry, attachX, attachY, cy: attachY - ry * 0.6 });
  }

  // 트렁크를 얇은 선이 아니라 밑동이 두툼하고 위로 갈수록 가늘어지는 채워진 도형으로 그린다
  // (뿌리 쪽 두 지점은 폭을 더 벌려 살짝 뿌리 플레어를 준다).
  const steps = 12 + tierCount * 4;
  const leftPts: string[] = [];
  const rightPts: string[] = [];
  for (let s = 0; s <= steps; s++) {
    const y = groundY - (trunkHeight * s) / steps;
    const cx = trunkX(y);
    const flare = s === 0 ? 1.6 : s === 1 ? 1.2 : 1;
    const halfW = (trunkW(y) * flare) / 2;
    leftPts.push(`${(cx - halfW).toFixed(1)},${y.toFixed(1)}`);
    rightPts.push(`${(cx + halfW).toFixed(1)},${y.toFixed(1)}`);
  }
  const trunkPath = `M ${leftPts.join(' L ')} L ${rightPts.slice().reverse().join(' L ')} Z`;

  // 층마다 캐노피 안으로 뻗는 굵은 가지 몇 개(장식용 — 잎 하나하나와 매칭시키지 않는다.
  // 실제 나무도 가지는 굵은 몇 갈래뿐이고 그 안에서 잎/열매가 무성하게 돋아난다).
  const branches: TreeBranch[] = [];
  tiers.forEach(({ t, rx, attachX, attachY }) => {
    const offset = (t % 2) * 14;
    [-64, -30, 0, 30, 64].forEach((baseDeg, ai) => {
      const rad = ((baseDeg + offset) * Math.PI) / 180;
      const len = rx * 0.8;
      const endX = attachX + Math.sin(rad) * len;
      const endY = attachY - Math.cos(rad) * len * 0.7;
      const ctrlX = attachX + Math.sin(rad) * len * 0.5;
      const ctrlY = attachY - len * 0.42;
      branches.push({ key: `${t}-${ai}`, d: `M ${attachX.toFixed(1)},${attachY.toFixed(1)} Q ${ctrlX.toFixed(1)},${ctrlY.toFixed(1)} ${endX.toFixed(1)},${endY.toFixed(1)}` });
    });
  });

  // 책(잎/열매)은 특정 가지 끝이 아니라, 자기 층의 캐노피 안에서 해바라기 씨앗 배열
  // (황금각 스파이럴)로 자연스럽게 흩뿌린다 — 사다리처럼 규칙적으로 보이지 않게 하기 위함.
  // 단, 스파이럴만으로는 좁은 캐노피에서 잎끼리 절반 넘게 겹치는 경우가 생기므로,
  // 같은 층에서 이미 배치된 잎과 너무 가까우면(원 넓이 50% 이상 가려질 거리) 반지름을
  // 조금씩 늘리고 각도도 틀어가며 자리를 찾는다.
  const goldenAngle = 137.508 * (Math.PI / 180);
  const minLeafDist = 42 * 0.58; // 이보다 가까우면 서로 절반 가까이 가려짐

  const tierMembers: { book: ReadBook; i: number; idxInTier: number }[][] = tiers.map(() => []);
  books.forEach((book, i) => {
    const rankFromBase = count - 1 - i;
    const tierIdx = Math.floor(rankFromBase / tierCapacity);
    const idxInTier = rankFromBase % tierCapacity;
    tierMembers[tierIdx].push({ book, i, idxInTier });
  });

  const leaves: TreeLeaf[] = [];
  tiers.forEach((tier, tierIdx) => {
    const placed: { x: number; y: number }[] = [];
    tierMembers[tierIdx].forEach(({ book, i, idxInTier }) => {
      let r = Math.sqrt((idxInTier + 0.5) / tier.countInTier);
      let theta = idxInTier * goldenAngle;
      let x = 0, y = 0;
      let attempts = 0;
      while (true) {
        x = tier.attachX + Math.cos(theta) * r * tier.rx * 0.92;
        y = tier.cy + Math.sin(theta) * r * tier.ry * 0.92;
        const collides = placed.some((p) => Math.hypot(p.x - x, p.y - y) < minLeafDist);
        if (!collides || attempts >= 14 || r > 1.35) break;
        r += 0.09;
        theta += goldenAngle * 0.35;
        attempts++;
      }
      placed.push({ x, y });
      const jitter = prand(i + 1);
      const rot = (jitter - 0.5) * 24;
      const stemX = x + (tier.attachX - x) * 0.22;
      const stemY = y + (tier.cy - y) * 0.22;
      leaves.push({ book, i, x, y, rot, stemX, stemY, color: leafGreen(i + 1, 0.9) });
    });
  });

  return { width, svgH, trunkPath, branches, leaves };
}
