pipeline {
    agent any

    environment {
        COMPOSE_PROJECT_NAME = 'kasbaksoskampus'
        APP_URL = 'http://host.docker.internal:8080'
        BACKEND_REPLICAS = '2'
    }

    stages {
        stage('Checkout SCM') {
            steps {
                checkout scm
            }
        }

        stage('Syntax & Integrity Test') {
            steps {
                sh '''
                    set -e
                    echo "=== Python Syntax Check ==="
                    if command -v python3 >/dev/null 2>&1; then
                        python3 -m py_compile backend/app.py backend/db.py
                    else
                        docker run --rm -v "$PWD/backend:/app" -w /app python:3.12-slim python -m py_compile app.py db.py
                    fi

                    echo "=== Docker Compose Validation ==="
                    docker compose config -q
                    echo "Syntax & Compose checks passed."
                '''
            }
        }

        stage('Build & Scale Deploy') {
            steps {
                sh '''
                    set -e
                    echo "=== Building & Deploying with ${BACKEND_REPLICAS} backend replicas ==="
                    docker compose up -d --build --scale backend=${BACKEND_REPLICAS}
                    docker compose ps
                '''
            }
        }

        stage('Health Check Verification') {
            steps {
                sh '''
                    set -e
                    echo "=== Waiting for Nginx & Backend cluster to become healthy ==="
                    TARGET="${APP_URL}/health"
                    for i in $(seq 1 12); do
                        if curl -fsS "$TARGET" >/dev/null 2>&1; then
                            echo "Health check passed on attempt $i!"
                            curl -fsSi "$TARGET" | grep -iE "HTTP/|X-Handled-By|status" || true
                            exit 0
                        fi
                        echo "Attempt $i failed, retrying in 3s..."
                        sleep 3
                    done
                    echo "Health check failed after 12 attempts."
                    exit 1
                '''
            }
        }
    }

    post {
        success {
            echo "Pipeline succeeded: KasBaksos Kampus deployed with ${BACKEND_REPLICAS} backend replicas."
        }
        failure {
            echo "Pipeline failed! Check stage logs above."
        }
    }
}
