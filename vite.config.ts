import { defineConfig, type Plugin } from 'vite'

/**
 * file:// 兼容插件：去掉 Vite 默认生成的 module / crossorigin 属性（仅 build 生效）。
 *
 * Chrome 对 file:// 页面（origin 'null'）的 ES module 与带 crossorigin 的资源请求
 * 会执行 CORS 校验并直接拦截，即使路径是相对的也会 404。这里配合 iife 输出把脚本
 * 降级为经典 defer 脚本，并去掉样式表的 crossorigin 属性；只改构建产物标签，
 * 不涉及业务代码。
 */
function fileProtocolHtml(): Plugin {
  return {
    name: 'scan-memories:file-protocol-html',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const result = html
          .replace(/\s+type="module"/g, '')
          .replace(/\s+crossorigin(?:="[^"]*")?/g, '')
          .replace(/<script\s+src=("(?:\.\/)?assets\/[^"]+")>/g, '<script defer src=$1>')
        if (result !== html) this.info('file-protocol-html: 已移除 module/crossorigin，脚本改为经典 defer 加载')
        return result
      },
    },
  }
}

// 构建产物的资源引用使用相对路径，使 dist/index.html 可通过 file:// 直接双击打开。
export default defineConfig({
  base: './',
  build: {
    // file:// 下 ES module 会被 CORS 拦截（origin 'null'），改用经典脚本输出。
    modulePreload: false,
    cssCodeSplit: false,
    rollupOptions: {
      output: { format: 'iife' },
    },
  },
  plugins: [fileProtocolHtml()],
})
