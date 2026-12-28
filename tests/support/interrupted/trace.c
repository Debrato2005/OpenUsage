#define _GNU_SOURCE
#include <assert.h>
#include <errno.h>
#include <stdio.h>
#include <string.h>
#include <sys/ptrace.h>
#include <linux/ptrace.h>
#include <sys/resource.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <unistd.h>

static int export_sync(pid_t tid, const char *dir) {
  struct ptrace_syscall_info i;
  assert(ptrace(PTRACE_GET_SYSCALL_INFO, tid, sizeof i, &i) > 0);
  if (i.op != PTRACE_SYSCALL_INFO_ENTRY ||
      (i.entry.nr != SYS_fsync && i.entry.nr != SYS_fdatasync))
    return 0;
  char fd[100], path[4096] = {0};
  snprintf(fd, sizeof fd, "/proc/%d/fd/%d", tid, (int)i.entry.args[0]);
  assert(readlink(fd, path, sizeof path - 1) > 0);
  if (strncmp(path, dir, strlen(dir)) || path[strlen(dir)] != '/')
    return 0;
  struct stat st;
  if (stat(fd, &st) || !S_ISREG(st.st_mode) || st.st_size <= 0)
    return 0;
  assert((st.st_mode & 0777) == 0600);
  return 1;
}

int main(int argc, char **v) {
  assert(argc >= 4);
  struct rlimit limit;
  assert(!getrlimit(RLIMIT_FSIZE, &limit) && limit.rlim_cur == RLIM_INFINITY);
  alarm(35);
  pid_t child = fork();
  assert(child >= 0);
  if (!child) {
    assert(signal(SIGXFSZ, SIG_DFL) != SIG_ERR);
    sigset_t set;
    sigemptyset(&set);
    sigaddset(&set, SIGXFSZ);
    assert(!sigprocmask(SIG_UNBLOCK, &set, NULL));
    assert(!ptrace(PTRACE_TRACEME, 0, 0, 0));
    raise(SIGSTOP);
    execv(v[3], v + 3);
    _exit(127);
  }
  int status, hit = 0, result = -1;
  assert(waitpid(child, &status, 0) == child && WIFSTOPPED(status));
  assert(
      !ptrace(PTRACE_SETOPTIONS, child, 0,
              PTRACE_O_EXITKILL | PTRACE_O_TRACECLONE | PTRACE_O_TRACESYSGOOD));
  assert(!ptrace(PTRACE_SYSCALL, child, 0, 0));
  pid_t tid;
  while ((tid = waitpid(-1, &status, __WALL)) > 0) {
    if (!WIFSTOPPED(status)) {
      if (tid == child)
        result =
            WIFEXITED(status) ? WEXITSTATUS(status) : 128 + WTERMSIG(status);
      continue;
    }
    int sig = WSTOPSIG(status);
    if (sig == (SIGTRAP | 128)) {
      sig = 0;
      if (!hit && export_sync(tid, v[1])) {
        assert(result == -1 && kill(child, SIGXFSZ) == 0);
        hit = 1;
      }
    } else if (sig == SIGTRAP || sig == SIGSTOP)
      sig = 0;
    assert(!ptrace(PTRACE_SYSCALL, tid, 0, sig) || errno == ESRCH);
  }
  assert(errno == ECHILD && hit && result >= 0);
  fprintf(stderr, "process SIGXFSZ injected\n");
  return result;
}
