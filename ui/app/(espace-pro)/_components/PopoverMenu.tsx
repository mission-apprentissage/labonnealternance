"use client"

import { fr } from "@codegouvfr/react-dsfr"
import { Box, ClickAwayListener, Grow, MenuItem, MenuList, Paper, Popper } from "@mui/material"
import Link from "next/link"
import type React from "react"
import type { Dispatch, ReactNode } from "react"
import { useEffect, useId, useRef, useState } from "react"
import { LIST_PAPER_SX, listOptionSx } from "@/app/_components/list-option-styles"

export type PopoverMenuAction = {
  label: string | React.ReactNode
  onClick?: (any) => void
  link?: string
  /** Complément lu après le libellé visible, pour distinguer une ligne de l'autre (RGAA 6.1). */
  hint?: string
  type: "button" | "link" | "externalLink"
  icon?: ReactNode
} | null

const MENU_ITEM_SX = listOptionSx({}, { display: "flex", alignItems: "center", gap: fr.spacing("2v") })

export const PopoverMenu = ({
  actions,
  title,
  resetFlagsOnClose,
}: {
  actions: PopoverMenuAction[]
  title: string
  resetFlagsOnClose?: Dispatch<React.SetStateAction<boolean>>[]
}) => {
  const [open, setOpen] = useState(false)
  const [anchorEl, setAnchorEl] = useState<HTMLButtonElement | null>(null)
  const anchorRef = useRef<HTMLButtonElement>(null)
  // Un menu par ligne de tableau, et la page quittée reste montée par <Activity> (cf. zone-ids.ts) : des id en dur se dupliqueraient.
  const buttonId = useId()
  const menuId = useId()

  const handleToggle = () => {
    setOpen((prevOpen) => !prevOpen)
    setAnchorEl(anchorRef.current)
  }

  const handleClose = (event: Event | React.SyntheticEvent) => {
    if (anchorRef.current && anchorRef.current.contains(event.target as HTMLElement)) {
      return
    }
    setOpen(false)
    if (resetFlagsOnClose?.length) {
      resetFlagsOnClose.forEach((reset) => reset(false))
    }
  }

  function handleListKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Tab") {
      event.preventDefault()
      setOpen(false)
    } else if (event.key === "Escape") {
      setOpen(false)
    }
  }

  const prevOpen = useRef(open)
  useEffect(() => {
    if (prevOpen.current === true && open === false) {
      anchorRef.current!.focus()
    }

    prevOpen.current = open
  }, [open])

  return (
    <Box>
      {/* Bouton natif : avec des children, le Button react-dsfr passe en icône + texte visible. Le DSFR masque lui-même le libellé d'un bouton icône seule. */}
      <button
        ref={anchorRef}
        type="button"
        id={buttonId}
        className={fr.cx("fr-btn", "fr-btn--tertiary-no-outline", "fr-icon-settings-5-line")}
        aria-controls={open ? menuId : undefined}
        aria-expanded={open ? "true" : undefined}
        aria-haspopup="true"
        onClick={handleToggle}
        style={{
          outlineOffset: 0,
        }}
        title={title}
      >
        {title}
      </button>
      <Popper
        sx={{
          zIndex: 1000,
        }}
        open={open}
        anchorEl={anchorEl}
        role={undefined}
        placement="bottom-start"
        transition
      >
        {({ TransitionProps, placement }) => (
          <Grow
            {...TransitionProps}
            style={{
              transformOrigin: placement === "bottom-start" ? "left top" : "left bottom",
            }}
          >
            <Paper elevation={0} sx={{ ...LIST_PAPER_SX, width: "100%", minWidth: "200px", maxWidth: "300px" }}>
              <ClickAwayListener onClickAway={handleClose}>
                <MenuList sx={{ py: 0, mt: "0 !important" }} autoFocusItem={open} id={menuId} aria-labelledby={buttonId} onKeyDown={handleListKeyDown}>
                  {actions.map((action, idx) => {
                    if (action === null) return null

                    const isLink = action.type === "link" || action.type === "externalLink"

                    if (isLink) {
                      return (
                        <MenuItem
                          key={idx}
                          // Lien interne en navigation client : pas de rechargement, qui couperait l'envoi des événements de mesure.
                          component={action.type === "link" ? Link : "a"}
                          href={action.link}
                          onClick={(event) => {
                            action.onClick?.(event)
                            handleClose(event)
                          }}
                          disableGutters
                          sx={MENU_ITEM_SX}
                          {...(action.type === "externalLink" ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                        >
                          {action.icon && <Box sx={{ display: "flex", color: fr.colors.decisions.text.actionHigh.blueFrance.default }}>{action.icon}</Box>}
                          {action.label}
                          {action.hint && <span className="fr-sr-only"> - {action.hint}</span>}
                          {action.type === "externalLink" && <span className="fr-sr-only"> - nouvelle fenêtre</span>}
                        </MenuItem>
                      )
                    }

                    return (
                      <MenuItem
                        key={idx}
                        onClick={(event) => {
                          action.onClick?.(event)
                          handleClose(event)
                        }}
                        disableGutters
                        sx={MENU_ITEM_SX}
                      >
                        {action.icon && <Box sx={{ display: "flex", color: fr.colors.decisions.text.actionHigh.blueFrance.default }}>{action.icon}</Box>}
                        {action.label}
                        {action.hint && <span className="fr-sr-only"> - {action.hint}</span>}
                      </MenuItem>
                    )
                  })}
                </MenuList>
              </ClickAwayListener>
            </Paper>
          </Grow>
        )}
      </Popper>
    </Box>
  )
}
