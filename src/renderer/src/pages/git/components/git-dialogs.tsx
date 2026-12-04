import { FetchDialog } from "./fetch-dialog"
import { GitCloneDialog } from "./git-clone-dialog"
import { PullDialog } from "./pull-dialog"
import { GitPageDialog as Dialog, GitPageDialogContent as DialogContent } from "@/pages/git/components/git-page-dialog"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { CreateTagDialog } from "./create-tag-dialog"
import { PushDialog } from "./push-dialog"
import { StashDialog } from "./stash-dialog"
import { RepositorySettingsDialog } from "@/pages/git/components/repository-settings-dialog"
import { TerminalPanel } from "@/components/workspace/components/layout-main/terminal-panel"
import { DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { toast } from "@/components/ui/sonner"
import { CreateBranchDialog, MergeBranchDialog } from "@/pages/git/components/branch-dialog"
import { cleanGitErrorMessage } from "@/pages/git/utils"
import type { GitPageModel } from "@/pages/git/hooks/use-git-page"

/** 新建分支 / 仓库设置 / 终端 / 合并分支弹窗 */
export function GitDialogs({ g }: { g: GitPageModel }) {
  const { repositorySettingsOpen, setRepositorySettingsOpen, terminalOpen, setTerminalOpen, repoPath, branches, createBranchOpen, setCreateBranchOpen, branchStartPoint, setBranchStartPoint, branchNamePrefix, setBranchNamePrefix, mergeBranchOpen, setMergeBranchOpen, refresh, stashRequest, setStashRequest, submitStash } = g

  return (
    <>
        {g.cloneParent && <GitCloneDialog parent={g.cloneParent} onClose={g.closeClone} onCloned={(path) => toast.success("克隆完成", { description: `${path}\n是否打开这个仓库？`, duration: 20000, action: { label: "打开仓库", onClick: () => g.setRepoPath(path) }, cancel: { label: "稍后", onClick: () => {} } })} />}
        {g.fetchRequest?.repoPath === repoPath && <FetchDialog key={"fetch:" + repoPath} repoPath={repoPath} initialRemote={g.fetchRequest.remote} onClose={() => g.setFetchRequest(null)} onFetch={g.submitFetch} />}
        {g.pullRequest?.repoPath === repoPath && <PullDialog key={"pull:" + repoPath} repoPath={repoPath} initialRemote={g.pullRequest.remote} initialBranch={g.pullRequest.branch} onClose={() => g.setPullRequest(null)} onPull={g.submitPull} onCancel={g.cancelPull} />}
        {g.pushRequest?.repoPath === repoPath && <PushDialog key={repoPath} repoPath={repoPath} initialRemote={g.pushRequest.remote} initialBranch={g.pushRequest.branch} onClose={() => g.setPushRequest(null)} onPush={g.submitPush} onCancel={g.cancelPush} />}
        <ConfirmDialog
          activityBarAccessible
          statusBarAccessible
          open={!!g.confirmation}
          onOpenChange={(open) => { if (!open) g.settleConfirmation(false) }}
          title="确认操作"
          description={<span className="whitespace-pre-line">{g.confirmation}</span>}
          tone={g.confirmationTone}
          confirmText="确认"
          onConfirm={() => g.settleConfirmation(true)}
        />
        {g.tagTarget?.repoPath === repoPath && (
          <CreateTagDialog key={repoPath + g.tagTarget.hash} repoPath={repoPath} hash={g.tagTarget.hash} onClose={() => g.setTagTarget(null)} onCreated={refresh} />
        )}
        {stashRequest && <StashDialog request={stashRequest} onClose={() => setStashRequest(null)} onSubmit={submitStash} />}
        {/* 弹窗：新建分支 */}
        <CreateBranchDialog
          open={createBranchOpen}
          onOpenChange={(open) => {
            setCreateBranchOpen(open)
            if (!open) {
              setBranchStartPoint(undefined)
              setBranchNamePrefix("")
            }
          }}
          currentBranch={branches.current}
          branches={branches.local}
          startPoint={branchStartPoint}
          namePrefix={branchNamePrefix}
          onCreate={async (name, startPoint, checkout) => {
            try {
              await window.electronAPI.git.createBranch(repoPath, name, startPoint, checkout)
              toast.success(`成功创建分支: ${name}`)
              await refresh()
            } catch (e: any) {
              toast.error("创建分支失败", { description: cleanGitErrorMessage(e) })
            }
          }}
        />

        <RepositorySettingsDialog open={repositorySettingsOpen} repoPath={repoPath} onOpenChange={setRepositorySettingsOpen} onSaved={() => {
          toast.success("仓库设置已保存")
          void refresh()
        }} />
        <Dialog open={terminalOpen} onOpenChange={setTerminalOpen}>
          <DialogContent onEscapeKeyDown={(event) => event.preventDefault()} className="git-dialog flex h-[min(560px,80vh)] max-w-4xl flex-col gap-2 p-4">
            <DialogHeader><DialogTitle className="text-sm">仓库终端</DialogTitle></DialogHeader>
            <div className="min-h-0 flex-1 overflow-hidden rounded-md border"><TerminalPanel key={repoPath} root={repoPath} onClose={() => setTerminalOpen(false)} /></div>
          </DialogContent>
        </Dialog>

        {/* 弹窗：合并分支 */}
        <MergeBranchDialog
          open={mergeBranchOpen}
          onOpenChange={setMergeBranchOpen}
          currentBranch={branches.current}
          branches={branches.local}
          onMerge={async (branch) => {
            try {
              const res = await window.electronAPI.git.merge(repoPath, branch)
              if (res.success) {
                toast.success("合并成功")
              } else {
                toast.warning(`合并完成，请检查冲突：${res.output}`)
              }
              await refresh()
            } catch (e: any) {
              toast.error("合并失败", { description: cleanGitErrorMessage(e) })
            }
          }}
        />
    </>
  )
}
