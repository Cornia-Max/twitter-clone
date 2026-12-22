"""FullyShardedDataParallel with one real rank: nothing has to be sharded."""
from ...nn.parallel.distributed import DistributedDataParallel
from ...nn.modules.module import Module
from ...nn.utils import clip_grad_norm_


class ShardingStrategy:
    NO_SHARD, FULL_SHARD, SHARD_GRAD_OP, HYBRID_SHARD = 'NO_SHARD', 'FULL_SHARD', 'SHARD_GRAD_OP', 'HYBRID_SHARD'


class StateDictType:
    FULL_STATE_DICT, LOCAL_STATE_DICT, SHARDED_STATE_DICT = 'full_state_dict', 'local_state_dict', 'sharded_state_dict'


class MixedPrecision:
    def __init__(self, param_dtype=None, reduce_dtype=None, buffer_dtype=None, **_):
        self.param_dtype, self.reduce_dtype, self.buffer_dtype = param_dtype, reduce_dtype, buffer_dtype


class CPUOffload:
    def __init__(self, offload_params=False):
        self.offload_params = offload_params


class FullStateDictConfig:
    def __init__(self, offload_to_cpu=False, rank0_only=False):
        self.offload_to_cpu, self.rank0_only = offload_to_cpu, rank0_only


class FullyShardedDataParallel(DistributedDataParallel):
    def __init__(self, module, process_group=None, sharding_strategy=None, **_):
        super().__init__(module, process_group=process_group)

    def clip_grad_norm_(self, max_norm, norm_type=2.0):
        return clip_grad_norm_(self.parameters(), max_norm, norm_type)

    def state_dict(self, *args, **kwargs):
        return self.module.state_dict(*args, **kwargs)

    @staticmethod
    def state_dict_type(module, kind=None, config=None):
        import contextlib
        return contextlib.nullcontext()


def fully_shard(module: Module, **_):
    return module
