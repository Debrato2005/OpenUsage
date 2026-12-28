#define _GNU_SOURCE
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ptrace.h>
#include <linux/ptrace.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <sys/uio.h>
#include <sys/user.h>
#include <sys/wait.h>
#include <unistd.h>
int main(int argc, char **v) {
  assert(argc >= 4);
  char *dir = v[1], *stage = v[2];
  int root = fork(), s, p, rc = 99, inject = 0, partial = 0, hit = 0;
  assert(root >= 0);
  int publishing = 0, published = 0;
  if (!root) {
    assert(ptrace(PTRACE_TRACEME, 0, 0, 0) == 0);
    raise(SIGSTOP);
    execv(v[3], v + 3);
    _exit(127);
  }
  waitpid(root, &s, 0);
  assert(
      !ptrace(PTRACE_SETOPTIONS, root, 0,
              PTRACE_O_EXITKILL | PTRACE_O_TRACECLONE | PTRACE_O_TRACESYSGOOD));
  ptrace(PTRACE_SYSCALL, root, 0, 0);
  while ((p = waitpid(-1, &s, __WALL)) > 0) {
    if (!WIFSTOPPED(s)) {
      if (p == root)
        rc = WIFEXITED(s) ? WEXITSTATUS(s) : 128 + WTERMSIG(s);
      continue;
    }
    int sig = WSTOPSIG(s);
    if (sig == (SIGTRAP | 128)) {
      sig = 0;
      struct ptrace_syscall_info i;
      assert(ptrace(PTRACE_GET_SYSCALL_INFO, p, sizeof i, &i) > 0);
      struct user_regs_struct r;
      if (i.op == PTRACE_SYSCALL_INFO_EXIT && p == publishing) {
        published = i.exit.rval == 0;
        publishing = 0;
      }
      if (i.op == PTRACE_SYSCALL_INFO_EXIT && p == partial) {
        assert(i.exit.rval > 0);
        partial = -1;
      } else if (i.op == PTRACE_SYSCALL_INFO_EXIT && p == inject) {
        assert(!ptrace(PTRACE_GETREGS, p, 0, &r));
        r.rax = -ENOSPC;
        assert(!ptrace(PTRACE_SETREGS, p, 0, &r));
        inject = 0;
        hit++;
      } else if (i.op == PTRACE_SYSCALL_INFO_ENTRY) {
        long n = i.entry.nr;
        unsigned long a = i.entry.args[0], b = i.entry.args[1];
        char path[4096] = {}, fd[100];
        char *kind = NULL;
        unsigned long addr = 0;
        if (n == SYS_openat && (i.entry.args[2] & O_CREAT)) {
          addr = b;
          kind = "create";
        }
        if (n == SYS_renameat2 || n == SYS_renameat || n == SYS_linkat) {
          addr = b;
          kind = "publish";
        }
        if (n == SYS_rename || n == SYS_link) {
          addr = a;
          kind = "publish";
        }
        if (addr) {
          struct iovec l = {path, 4095}, rem = {(void *)addr, 4095};
          assert(process_vm_readv(p, &l, 1, &rem, 1, 0) > 0);
        }
        if (n == SYS_fsync || n == SYS_fdatasync || n == SYS_write) {
          sprintf(fd, "/proc/%d/fd/%ld", p, a);
          assert(readlink(fd, path, 4095) > 0);
          kind = n == SYS_write       ? "write"
                 : !strcmp(path, dir) ? "dirsync"
                                      : "sync";
        }
        if (kind && !strncmp(path, dir, strlen(dir)) &&
            (!strcmp(path, dir) || path[strlen(dir)] == '/')) {
          if (n == SYS_write) {
            struct stat st;
            assert(!stat(fd, &st));
            assert((st.st_mode & 0777) == 0600);
          }
          if (!strcmp(kind, "publish"))
            publishing = p;
          if (!hit && !strcmp(stage, kind) &&
              (strcmp(stage, "dirsync") || published)) {
            assert(!ptrace(PTRACE_GETREGS, p, 0, &r));
            if (n == SYS_write && !partial && r.rdx > 1) {
              r.rdx /= 2;
              partial = p;
            } else {
              inject = p;
              r.orig_rax = -1;
            }
            assert(!ptrace(PTRACE_SETREGS, p, 0, &r));
          }
        }
      }
    }
    if (sig == SIGTRAP || sig == SIGSTOP)
      sig = 0;
    ptrace(PTRACE_SYSCALL, p, 0, sig);
  }
  assert(hit == 1 && (strcmp(stage, "write") || partial == -1));
  return rc;
}
