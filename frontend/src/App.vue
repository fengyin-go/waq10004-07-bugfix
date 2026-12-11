<template>
  <div class="app-shell">
    <aside class="app-side">
      <h1 class="app-title">生态监测台</h1>
      <nav class="nav-list">
        <RouterLink v-for="item in navItems" :key="item.path" :to="item.path" class="nav-item">
          {{ item.label }}
        </RouterLink>
        <a v-for="item in lightNavItems" :key="item.href" :href="item.href" class="nav-item nav-item-light" :data-testid="item.testid">
          {{ item.label }}
          <span class="nav-tag">复查交付</span>
        </a>
      </nav>
    </aside>
    <main class="app-main">
      <header class="app-head">
        <span class="head-desc">生态监测站记录野外样方数据，沿样线核对比对植被覆盖与物种分布。</span>
      </header>
      <RouterView :key="$route.path" />
    </main>
  </div>
</template>

<script setup lang="ts">
const navItems = [{ label: "运营概览", path: "/" }, { label: "监测样地", path: "/plot" }, { label: "植被样方", path: "/quadrat" }, { label: "土壤剖面", path: "/soil" }, { label: "水样记录", path: "/watersample" }, { label: "空气质量", path: "/airquality" }, { label: "动物观测", path: "/wildlife" }, { label: "物候记录", path: "/phenology" }, { label: "冠层覆盖", path: "/canopy" }, { label: "凋落物", path: "/litter" }, { label: "根系采样", path: "/root" }, { label: "昆虫诱捕", path: "/insect" }, { label: "鸟类调查", path: "/bird" }, { label: "两栖调查", path: "/amphibian" }, { label: "栖息地评估", path: "/habitat" }, { label: "干扰记录", path: "/disturbance" }, { label: "恢复样地", path: "/restoration" }, { label: "碳储量", path: "/carbon" }, { label: "年度汇总", path: "/summary" }]

// 轻量多页入口（无 Vue 运行时，冷开脚本传输远低于 40000 字节），与工作台共用同一套 localStorage 台账。
const lightNavItems = [
  { label: "植被样方轻量确认台", href: "/quadrat.html", testid: "nav-light-quadrat" },
  { label: "样方发放复查入口", href: "/review.html", testid: "nav-review-entry" },
  { label: "南坡出队登记", href: "/outteam.html", testid: "nav-outteam" },
]
</script>
