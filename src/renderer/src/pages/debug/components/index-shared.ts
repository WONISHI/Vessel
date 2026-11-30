import { CaseSensitive, Binary, Code, Database, Languages, Link, Palette, Terminal, Waypoints, Wifi } from "lucide-react"
export const groups = [
  {
    title: "数据与颜色",
    items: [
      { id: "json", title: "JSON 格式化", icon: Code },
      { id: "color", title: "颜色转换", icon: Palette }
    ]
  },
  {
    title: "文本与编码",
    items: [
      { id: "case-convert", title: "转写工具", icon: CaseSensitive },
      { id: "base64", title: "Base64", icon: Binary },
      { id: "url", title: "URL 编解码", icon: Link },
      { id: "translate", title: "翻译", icon: Languages }
    ]
  },
  {
    title: "远程连接",
    items: [
      { id: "ssh", title: "SSH 连接", icon: Terminal },
      { id: "database", title: "数据库", icon: Database }
    ]
  }
]

export const getDevToolGroups = (proxyEnabled: boolean) => [...groups, { title: "网络", items: [{ id: "network", title: "网络测试", icon: Wifi }, ...(proxyEnabled ? [{ id: "proxy", title: "代理", icon: Waypoints }] : [])] }]
