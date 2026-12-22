"""torchrun as a module: `python -m torch.distributed.run` and what other launchers take from it."""
import argparse
import subprocess
import sys


def get_args_parser():
    parser = argparse.ArgumentParser(description='Torch Distributed Elastic Training Launcher')

    def add(*names, **options):
        either = ((name, name[:2] + name[2:].replace('-', '_')) for name in names)
        parser.add_argument(*dict.fromkeys(name for pair in either for name in pair), **options)
    add('--nnodes', type=str, default='1:1', help='Number of nodes, or the range of nodes in form <min_nodes>:<max_nodes>.')
    add('--nproc-per-node', type=str, default='1', help='Number of workers per node; supported values: [auto, cpu, gpu, int].')
    add('--rdzv-backend', type=str, default='static', help='Rendezvous backend.')
    add('--rdzv-endpoint', type=str, default='', help='Rendezvous backend endpoint; usually in form <host>:<port>.')
    add('--rdzv-id', type=str, default='none', help='User-defined group id.')
    add('--rdzv-conf', type=str, default='', help='Additional rendezvous configuration (<key1>=<value1>,<key2>=<value2>,...).')
    add('--standalone', action='store_true', help='Start a local standalone rendezvous backend on a free port.')
    add('--max-restarts', type=int, default=0, help='Maximum number of worker group restarts before failing.')
    add('--monitor-interval', type=float, default=0.1, help='Interval, in seconds, to monitor the state of workers.')
    add('--start-method', type=str, default='spawn', choices=['spawn', 'fork', 'forkserver'],
        help='Multiprocessing start method to use when creating workers.')
    add('--role', type=str, default='default', help='User-defined role for the workers.')
    add('-m', '--module', action='store_true', help='Interpret the training script as a Python module.')
    add('--no-python', action='store_true', help='Skip prepending the training script with "python".')
    add('--run-path', action='store_true', help='Run the training script with runpy.run_path inside of this interpreter.')
    add('--log-dir', type=str, default=None, help='Base directory to use for log files.')
    add('-r', '--redirects', type=str, default='0', help='Redirect std streams into a log file in the log directory.')
    add('-t', '--tee', type=str, default='0', help='Tee std streams into a log file and also to console.')
    add('--local-ranks-filter', type=str, default='', help='Only show logs from specified ranks in console.')
    add('--node-rank', type=int, default=0, help='Rank of the node for multi-node distributed training.')
    add('--master-addr', type=str, default='127.0.0.1', help='Address of the master node (rank 0).')
    add('--master-port', type=int, default=29500, help='Port on the master node (rank 0).')
    add('--local-addr', type=str, default=None, help='Address of the local node.')
    parser.add_argument('training_script', type=str, help='Full path to the script to be launched in parallel.')
    parser.add_argument('training_script_args', nargs=argparse.REMAINDER)
    return parser


def parse_args(args):
    return get_args_parser().parse_args(args)


def main(args=None):
    args = list(sys.argv[1:] if args is None else args)
    parse_args(args)
    subprocess.run(['torchrun', *args], check=True)


def run(args):
    """`args` as the parser gives them."""
    known = {action.dest: action for action in get_args_parser()._actions}
    command = []
    for name, value in vars(args).items():
        action = known.get(name)
        if action is None or name.startswith('training_script') or value == action.default:
            continue
        command.append(action.option_strings[0])
        if action.nargs != 0:
            command.append(str(value))
    main([*command, args.training_script, *args.training_script_args])


if __name__ == '__main__':
    main()
