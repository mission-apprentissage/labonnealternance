import fs from "node:fs"
import path from "node:path"
import ejs from "ejs"
import { describe, expect, it } from "vitest"

import { __dirname } from "@/common/utils/dirname"
import { getEmailLogos } from "@/common/utils/email-logos"
import { getStaticFilePath } from "@/common/utils/get-static-file-path"
import config from "@/config"

const uiPublicDir = path.join(__dirname(import.meta.url), "../../../../ui/public")

const renderPartial = (name: string) =>
  new Promise<string>((resolve, reject) =>
    ejs.renderFile(getStaticFilePath(`templates/partials/${name}.ejs`), { data: { publicEmail: "contact@exemple.fr", images: getEmailLogos() } }, (err, html) =>
      err ? reject(err) : resolve(html)
    )
  )

describe("getEmailLogos", () => {
  it.each(Object.entries(getEmailLogos()))("%s pointe vers un fichier de ui/public", (_key, url) => {
    const relativePath = url.replace(config.publicUrl, "")

    expect(fs.existsSync(path.join(uiPublicDir, relativePath)), `fichier attendu : ui/public${relativePath}`).toBe(true)
  })

  it.each(["header", "footer"])("suffit au partial %s, sans image vide", async (name) => {
    const html = await renderPartial(name)

    expect(html).toContain("<mj-image")
    expect(html).not.toMatch(/src="\s*"/)
  })
})
