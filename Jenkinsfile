pipeline {
    // No global agent: each stage group picks its own agent.
    // Nothing runs on the Jenkins controller.
    agent none

    options {
        skipDefaultCheckout(true)
        timestamps()
        disableConcurrentBuilds()
    }

    environment {
        // Only credential IDs live here. They are names, not secrets.
        // Create each one in Jenkins (see README.md for the full table).
        DOCKERHUB_CREDENTIAL_ID      = 'dockerhub-credentials'     // Username with password
        GITHUB_CREDENTIAL_ID         = 'git-access'                // Username with password
        GITHUB_URL_CREDENTIAL_ID     = 'github-repo-url'           // Secret text
        DOCKERHUB_REPO_CREDENTIAL_ID = 'dockerhub-repository'      // Secret text
        POSTGRES_USER_CREDENTIAL_ID  = 'postgres-user'             // Secret text
        POSTGRES_PASS_CREDENTIAL_ID  = 'postgres-password'         // Secret text

        IMAGE_TAG = "${BUILD_NUMBER}"
        HOST_PORT = '9090'
    }

    stages {

        // ================= BUILD SERVER =================
        stage('Build Server Operations') {
            agent { label 'build-server' }

            stages {

                stage('Fetch GitHub Repository') {
                    steps {
                        withCredentials([string(credentialsId: "${GITHUB_URL_CREDENTIAL_ID}", variable: 'REPO_URL')]) {
                            git url: env.REPO_URL, branch: 'main', credentialsId: "${GITHUB_CREDENTIAL_ID}"
                        }
                    }
                }

                stage('Build Docker Images') {
                    steps {
                        withCredentials([
                            usernamePassword(
                                credentialsId: "${DOCKERHUB_CREDENTIAL_ID}",
                                usernameVariable: 'DH_USER',
                                passwordVariable: 'DH_PASS'
                            ),
                            string(credentialsId: "${DOCKERHUB_REPO_CREDENTIAL_ID}", variable: 'DH_REPO')
                        ]) {
                            sh '''
                                docker build -t "${DH_USER}/${DH_REPO}:${IMAGE_TAG}" -t "${DH_USER}/${DH_REPO}:latest" .
                                docker build -t "${DH_USER}/${DH_REPO}-api:${IMAGE_TAG}" -t "${DH_USER}/${DH_REPO}-api:latest" ./api
                            '''
                        }
                    }
                }

                stage('Login to Docker Hub') {
                    steps {
                        withCredentials([usernamePassword(
                            credentialsId: "${DOCKERHUB_CREDENTIAL_ID}",
                            usernameVariable: 'DH_USER',
                            passwordVariable: 'DH_PASS'
                        )]) {
                            sh 'echo "$DH_PASS" | docker login -u "$DH_USER" --password-stdin'
                        }
                    }
                }

                stage('Push Images to Docker Hub') {
                    steps {
                        withCredentials([
                            usernamePassword(
                                credentialsId: "${DOCKERHUB_CREDENTIAL_ID}",
                                usernameVariable: 'DH_USER',
                                passwordVariable: 'DH_PASS'
                            ),
                            string(credentialsId: "${DOCKERHUB_REPO_CREDENTIAL_ID}", variable: 'DH_REPO')
                        ]) {
                            sh '''
                                docker push "${DH_USER}/${DH_REPO}:${IMAGE_TAG}"
                                docker push "${DH_USER}/${DH_REPO}:latest"
                                docker push "${DH_USER}/${DH_REPO}-api:${IMAGE_TAG}"
                                docker push "${DH_USER}/${DH_REPO}-api:latest"
                            '''
                        }
                    }
                }
            }

            post {
                always {
                    sh 'docker logout || true'
                    sh 'docker image prune -f || true'
                }
            }
        }

        // ================= DEPLOYMENT SERVER =================
        stage('Deployment Server Operations') {
            agent { label 'deploy-agent' }

            stages {

                stage('Fetch Compose File') {
                    steps {
                        withCredentials([string(credentialsId: "${GITHUB_URL_CREDENTIAL_ID}", variable: 'REPO_URL')]) {
                            git url: env.REPO_URL, branch: 'main', credentialsId: "${GITHUB_CREDENTIAL_ID}"
                        }
                    }
                }

                stage('Pull and Start Containers') {
                    steps {
                        withCredentials([
                            usernamePassword(
                                credentialsId: "${DOCKERHUB_CREDENTIAL_ID}",
                                usernameVariable: 'DH_USER',
                                passwordVariable: 'DH_PASS'
                            ),
                            string(credentialsId: "${DOCKERHUB_REPO_CREDENTIAL_ID}", variable: 'DH_REPO'),
                            string(credentialsId: "${POSTGRES_USER_CREDENTIAL_ID}", variable: 'POSTGRES_USER'),
                            string(credentialsId: "${POSTGRES_PASS_CREDENTIAL_ID}", variable: 'POSTGRES_PASSWORD')
                        ]) {
                            sh '''
                                set -e
                                echo "$DH_PASS" | docker login -u "$DH_USER" --password-stdin

                                # Remove the old standalone container from the earlier pipeline version
                                # (it holds port 9090). NEVER use "down -v": that deletes database data.
                                docker rm -f company-website 2>/dev/null || true

                                export WEB_IMAGE="${DH_USER}/${DH_REPO}:${IMAGE_TAG}"
                                export API_IMAGE="${DH_USER}/${DH_REPO}-api:${IMAGE_TAG}"

                                docker compose pull
                                docker compose up -d --remove-orphans --no-build
                            '''
                        }
                    }
                }

                stage('Verify Deployment') {
                    steps {
                        sh '''
                            docker compose ps

                            for i in 1 2 3 4 5 6; do
                                if curl -fsS "http://localhost:${HOST_PORT}/" > /dev/null && \
                                   curl -fsS "http://localhost:${HOST_PORT}/api/health"; then
                                    echo ""
                                    echo "Deployment verified: website, API and database are working."
                                    exit 0
                                fi
                                echo "Waiting for application to start (attempt $i/6)..."
                                sleep 5
                            done

                            echo "Deployment verification failed."
                            docker compose logs --tail=50
                            exit 1
                        '''
                    }
                }
            }

            post {
                always {
                    sh 'docker logout || true'
                }
                success {
                    echo "Application deployed on port ${HOST_PORT} of the deployment server."
                }
                failure {
                    echo 'Deployment failed. Check the stage logs above.'
                }
            }
        }
    }
}
