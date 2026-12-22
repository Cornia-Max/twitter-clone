/** The examples of Spheron's own docs (docs.spheron.network/connecting), word for word. */
export const EXAMPLES = [
  {
    id: 'basic',
    label: 'Basic',
    hint: 'Install essential packages and update the system.',
    code: `#cloud-config
# Update package database and install essential packages
packages:
  - curl
  - git
  - build-essential
  - python3-pip

# Run commands on first boot
runcmd:
  - echo "Instance setup started" >> /var/log/startup.log
  - apt-get update
  - systemctl enable docker
  - echo "Setup complete" >> /var/log/startup.log`
  },
  {
    id: 'docker',
    label: 'Docker',
    hint: 'Install Docker and Docker Compose with required dependencies.',
    code: `#cloud-config
# Install Docker and Docker Compose
packages:
  - apt-transport-https
  - ca-certificates
  - curl
  - gnupg
  - lsb-release

runcmd:
  - curl -fsSL https://get.docker.com -o get-docker.sh
  - sh get-docker.sh
  - usermod -aG docker ubuntu
  - curl -L "https://github.com/docker/compose/releases/latest/download/docker-compose-$(uname -s)-$(uname -m)" -o /usr/local/bin/docker-compose
  - chmod +x /usr/local/bin/docker-compose
  - systemctl enable docker
  - systemctl start docker`
  },
  {
    id: 'gpu',
    label: 'GPU',
    hint: 'Install NVIDIA drivers, CUDA toolkit, and nvidia-docker.',
    code: `#cloud-config
# Setup NVIDIA drivers and CUDA
packages:
  - build-essential

runcmd:
  # Kernel headers for the running kernel ($(uname -r) expands in runcmd, not in packages)
  - apt-get install -y linux-headers-$(uname -r)

  # Add NVIDIA package repositories
  - wget https://developer.download.nvidia.com/compute/cuda/repos/ubuntu2004/x86_64/cuda-keyring_1.0-1_all.deb
  - dpkg -i cuda-keyring_1.0-1_all.deb
  - apt-get update

  # Install CUDA and drivers
  - apt-get install -y cuda-toolkit-12-2
  - apt-get install -y nvidia-driver-535

  # Install nvidia-docker
  - distribution=$(. /etc/os-release;echo $ID$VERSION_ID)
  - curl -s -L https://nvidia.github.io/nvidia-docker/gpgkey | apt-key add -
  - curl -s -L https://nvidia.github.io/nvidia-docker/$distribution/nvidia-docker.list | tee /etc/apt/sources.list.d/nvidia-docker.list
  - apt-get update && apt-get install -y nvidia-docker2
  - systemctl restart docker

  # Verify installation
  - nvidia-smi >> /var/log/gpu-setup.log`
  },
  {
    id: 'ml',
    label: 'ML/AI',
    hint: 'Complete Python ML stack with PyTorch, TensorFlow, and Jupyter.',
    code: `#cloud-config
# Machine Learning environment setup
packages:
  - python3-pip
  - python3-dev
  - python3-venv
  - git
  - wget
  - tmux

runcmd:
  # Create virtual environment, then call its binaries by path (runcmd has no \`source\`)
  - python3 -m venv /opt/ml-env

  # Install ML frameworks
  - /opt/ml-env/bin/pip install --upgrade pip
  - /opt/ml-env/bin/pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu118
  - /opt/ml-env/bin/pip install transformers datasets accelerate
  - /opt/ml-env/bin/pip install jupyter notebook

  # Setup Jupyter
  - /opt/ml-env/bin/jupyter notebook --generate-config
  - echo "c.NotebookApp.ip = '0.0.0.0'" >> ~/.jupyter/jupyter_notebook_config.py
  - echo "c.NotebookApp.allow_remote_access = True" >> ~/.jupyter/jupyter_notebook_config.py

  # Create workspace
  - mkdir -p /workspace/models /workspace/datasets /workspace/notebooks
  - echo "ML environment ready" >> /var/log/ml-setup.log`
  },
  {
    id: 'monitoring',
    label: 'Monitoring',
    hint: 'Run Prometheus, Grafana, and Node Exporter in Docker. Replace <grafana-password> with a password of your own: every port on an instance is reachable from the internet.',
    code: `#cloud-config
# Setup monitoring with Prometheus and Grafana
runcmd:
  - curl -fsSL https://get.docker.com | sh
  - docker volume create prometheus_data
  - docker volume create grafana_data
  - docker run -d --restart unless-stopped --name prometheus -p 9090:9090 -v prometheus_data:/prometheus prom/prometheus:latest
  - docker run -d --restart unless-stopped --name grafana -p 3000:3000 -v grafana_data:/var/lib/grafana -e GF_SECURITY_ADMIN_PASSWORD=<grafana-password> grafana/grafana:latest
  - docker run -d --restart unless-stopped --name node-exporter -p 9100:9100 prom/node-exporter:latest`
  },
  {
    id: 'shell',
    label: 'Shell',
    hint: 'A plain shell script. Its lines run in order as one script, and comment lines are dropped.',
    code: `#!/bin/bash
# Comment lines, including the line above, are dropped before the script is sent

# Update system
apt-get update && apt-get upgrade -y

# Install essential packages
apt-get install -y build-essential curl wget git vim htop

# Create directories
mkdir -p /opt/app /var/log/app

# Set up environment variables
echo "export APP_HOME=/opt/app" >> /etc/environment
echo "export NODE_ENV=production" >> /etc/environment

# Clone repository (example)
cd /opt/app
git clone https://github.com/example/app.git .

# Install dependencies and start the service in the background, so the script can finish
npm install
npm run build
nohup npm start > /var/log/app/app.log 2>&1 &

# Log completion
echo "Setup completed at $(date)" >> /var/log/setup.log`
  }
] as const;
